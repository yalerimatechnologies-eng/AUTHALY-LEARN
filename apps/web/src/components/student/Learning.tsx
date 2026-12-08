import { useSiteConfig } from '../../services/siteConfig';
import { MyGroups } from './MyGroups';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, BarChart3, BookOpen, CalendarDays, HelpCircle, Radio } from 'lucide-react';
import { recordVisit } from '../../services/securityService';
import {
  errorText, loadContent, materialFile, startQuiz, submitQuiz,
  type Content, type Material, type Quiz,
} from '../../services/studentService';
import { BrandFooter } from '../Brand';

export type LearningTab = 'home' | 'lessons' | 'quizzes' | 'news';

const card = 'authaly-glass p-4 space-y-2 text-[#0A0D14]';
const muted = 'text-sm text-slate-500';
const button = 'min-h-[44px] rounded-xl bg-[#0055FF] px-4 text-sm font-bold text-white disabled:opacity-50';

const Problem: React.FC<{ text: string }> = ({ text }) => (
  <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{text}</div>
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
      {items.length === 0 && <p className={card}>No lessons or notes have been published yet.</p>}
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
          {files[m.id] && <a className="block text-sm font-bold text-[#0055FF] underline" href={files[m.id]} download={m.title}>Save to device</a>}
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

  const begin = async (quiz: Quiz) => {
    setBusy(true);
    setError('');
    setResult('');
    try {
      const seconds = await startQuiz(quiz.id);
      setEndsAt(seconds === null ? null : Date.now() + seconds * 1000);
      setLeft(seconds);
      setAnswers({});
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

  if (active) {
    return (
      <>
        <h3 className="text-lg font-bold text-white">{active.title}</h3>
        {left !== null && (
          <p role="timer" className="sticky top-0 rounded-xl bg-[#06080C] p-2 text-center font-bold text-white">
            Time left {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </p>
        )}
        {active.questions.map((q, i) => (
          <fieldset key={q.id} className={card}>
            <legend className="sr-only">Question {i + 1}</legend>
            <p className="font-semibold">{i + 1}. {q.prompt}</p>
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
          <button type="button" className={button} disabled={busy || Object.keys(answers).length < active.questions.length} onClick={() => void submit()}>
            {busy ? 'Submitting…' : 'Submit answers'}
          </button>
          <button type="button" className="px-3 text-sm font-semibold text-white" onClick={() => setActive(null)}>Cancel</button>
        </div>
      </>
    );
  }

  return (
    <>
      {result && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{result}</p>}
      {error && <Problem text={error} />}
      {content.quizzes.length === 0 && <p className={card}>No quizzes are published for you yet.</p>}
      {content.quizzes.map((q) => (
        <article key={q.id} className={card}>
          <h3 className="font-bold">{q.title}</h3>
          <p className={muted}>{q.topic} · {q.questions.length} questions</p>
          <p className={muted}>
            {q.timeLimitMinutes > 0 ? `${q.timeLimitMinutes} minutes` : 'Untimed'} · attempts {content.attempts.filter((a) => a.quiz_id === q.id).length}
            {q.maxAttempts ? ` of ${q.maxAttempts}` : ''}
            {q.closesAt ? (Date.parse(q.closesAt) <= Date.now() ? ` · CLOSED on ${new Date(q.closesAt).toLocaleString()}` : ` · closes ${new Date(q.closesAt).toLocaleString()}`) : ''}
            {q.opensAt && Date.parse(q.opensAt) > Date.now() ? ` · opens ${new Date(q.opensAt).toLocaleString()}` : ''}
          </p>
          <button type="button" className={button} disabled={busy || q.questions.length === 0 || (Boolean(q.closesAt) && Date.parse(q.closesAt as string) <= Date.now())} onClick={() => void begin(q)}>{q.closesAt && Date.parse(q.closesAt) <= Date.now() ? 'Closed' : 'Start quiz'}</button>
        </article>
      ))}
      <h3 className="pt-3 font-bold text-white">My results</h3>
      {content.attempts.length === 0 && <p className={card}>You have not submitted a quiz yet.</p>}
      {content.attempts.map((a) => (
        <p key={a.id} className={card}>
          <span className="font-semibold">{a.quiz_title}</span> — {a.score}/{a.total}
          <span className={`block ${muted}`}>{new Date(a.created_at).toLocaleString()}</span>
        </p>
      ))}
    </>
  );
};

// Stays mounted while hidden so an open quiz is never lost by switching tabs.
export const Learning: React.FC<{ tab: LearningTab | null; onReady: () => void }> = ({ tab, onReady }) => {
  const site = useSiteConfig();
  const [content, setContent] = useState<Content | null>(null);
  const [error, setError] = useState('');
  const [visits, setVisits] = useState<{ days: number; classes: number } | null>(null);
  const [visitError, setVisitError] = useState('');

  useEffect(() => {
    if (tab !== 'home') return;
    recordVisit().then(
      (v) => { setVisits(v); setVisitError(''); },
      (e) => setVisitError(errorText(e))
    );
  }, [tab]);

  const total = content?.attempts.reduce((n, a) => n + a.total, 0) ?? 0;
  const average = total ? `${Math.round((content!.attempts.reduce((n, a) => n + a.score, 0) / total) * 100)}%` : null;

  const load = useCallback(async () => {
    setError('');
    try {
      setContent(await loadContent());
    } catch (e) {
      setError(errorText(e));
    } finally {
      onReady();
    }
  }, [onReady]);

  useEffect(() => {
    if (tab) void load();
  }, [tab, load]);

  return (
    <div hidden={!tab} className={`min-h-0 flex-1 space-y-3 overflow-y-auto p-4 ${tab === 'quizzes' ? 'authaly-quiz-bg' : 'authaly-dash'}`}>
      {error && <Problem text={error} />}
      {!content && !error && (
        <div role="status" aria-label="Loading" className="space-y-3">
          <div className="authaly-shimmer h-28 rounded-3xl" />
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((n) => <div key={n} className="authaly-shimmer h-28 rounded-2xl" />)}
          </div>
        </div>
      )}
      {content && (
        <>
          {tab === 'home' && (
            <>
              <div className="authaly-hero">
                <p className="text-xs font-semibold uppercase tracking-widest text-white/70">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                <h2 className="text-2xl font-extrabold">{site.student.headline}</h2>
                <p className="text-sm text-white/80">{content.announcements[0]?.title ?? 'No announcements yet.'}</p>
              </div>
              <MyGroups />
              <div className="grid grid-cols-2 gap-3">
                {([
                  ['classes', 'Classes attended', visits?.classes, Radio],
                  ['days', 'Days active', visits?.days, CalendarDays],
                  ['quizzes_done', 'Quizzes done', new Set(content.attempts.map((a) => a.quiz_id)).size, Award],
                  ['average', 'Average score', average, BarChart3],
                  ['lessons', 'Lessons', content.materials.length, BookOpen],
                  ['quizzes_open', 'Quizzes open', content.quizzes.length, HelpCircle],
                ] as const)
                  .filter(([id]) => !site.student.cardsHidden.includes(id))
                  .sort((x, y) => site.student.cardOrder.indexOf(x[0]) - site.student.cardOrder.indexOf(y[0]))
                  .map(([id, label, value, Icon]) => (
                  <div key={id} className="authaly-glass authaly-stat p-4">
                    <Icon className="h-6 w-6 text-[#0055FF]" />
                    <p className="mt-2 text-2xl font-extrabold">{value ?? '–'}</p>
                    <p className="text-xs text-slate-600">{label}</p>
                  </div>
                ))}
              </div>
              {visitError && <p role="alert" className="text-xs text-red-700">Attendance is unavailable: {visitError}</p>}
              <BrandFooter place="app" className="text-center text-xs text-slate-500" />
            </>
          )}
          {tab === 'lessons' && <Lessons items={content.materials} />}
          <div hidden={tab !== 'quizzes'} className="space-y-3">
            <Quizzes content={content} onSubmitted={() => void load()} />
          </div>
          {tab === 'news' && (
            <>
              {content.announcements.length === 0 && <p className={card}>No announcements yet.</p>}
              {content.announcements.map((a) => (
                <article key={a.id} className={card}>
                  <h3 className="font-bold">{a.title}</h3>
                  <p className="whitespace-pre-wrap text-sm">{a.body}</p>
                  <p className={muted}>{a.priority} · {new Date(a.createdAt).toLocaleString()}</p>
                </article>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
};
