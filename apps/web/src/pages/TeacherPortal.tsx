import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Clock, Crown, Home, Loader2, LogOut, User } from 'lucide-react';
import { LogoLoader } from '../components/LogoLoader';
import { ThemeToggle } from '../components/ThemeToggle';
import { Subscription } from '../components/Subscription';
import { MaintenanceBanner } from '../components/MaintenanceBanner';
import { currentTeacherUser, teacherRegister, teacherSignIn, teacherSignOut } from '../services/teacherService';
import { myTeacherStatus, naira, plansAndStatus, teacherApply, teacherUpdateProfile, type PlanStatus, type TeacherStatus } from '../services/billingService';
import { BrandFooter, BrandLogo, BrandName } from '../components/Brand';

const field = 'authaly-input w-full rounded-xl px-4 py-3 text-base text-[#0A0D14]';
const primary = 'authaly-btn-3d min-h-[50px] w-full rounded-xl px-5 text-base font-bold text-white disabled:opacity-50';
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

const Stage: React.FC<{ children?: React.ReactNode; title: string; sub?: string }> = ({ children, title, sub }) => (
  <div className="authaly-chat-bg flex min-h-screen items-center justify-center p-5">
    <div className="authaly-glass authaly-card-rise w-full max-w-md space-y-4 p-6 text-[#0A0D14]">
      <div className="text-center">
        <BrandLogo alt="" width={80} height={80} className="authaly-float mx-auto h-20 w-20" />
        <h1 className="mt-2 text-xl font-extrabold">{title}</h1>
        {sub && <p className="text-sm text-slate-600">{sub}</p>}
      </div>
      {children}
      <BrandFooter place="app" className="text-center text-[11px] text-slate-500" />
    </div>
  </div>
);

function TeacherAuth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'login') {
        await teacherSignIn(email, password);
        onDone();
      } else {
        const r = await teacherRegister(name, email, password);
        if (r.needsEmailConfirmation) setMsg({ ok: true, text: 'Check your email and tap the link to confirm. Then sign in here.' });
        else onDone();
      }
    } catch (err) {
      setMsg({ ok: false, text: say(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stage title="Teacher portal" sub={mode === 'login' ? 'Sign in to teach on Authaly' : 'Create your teacher account'}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        {mode === 'register' && <input aria-label="Full name" autoComplete="name" className={field} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required />}
        <input aria-label="Email" type="email" autoComplete="email" className={field} placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input aria-label="Password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={field} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>
      <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setMsg(null); }} className="min-h-[44px] w-full text-sm font-semibold text-[#0055FF]">
        {mode === 'login' ? 'New teacher? Create an account' : 'Already have an account? Sign in'}
      </button>
      <p className="text-center text-xs text-slate-500">After you sign up you apply to teach. The owner approves teachers before they can start.</p>
    </Stage>
  );
}

function Apply({ initial, rejected, onDone, onOut }: { initial: TeacherStatus; rejected: boolean; onDone: () => void; onOut: () => void }) {
  const [name, setName] = useState(initial.fullName ?? '');
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [subject, setSubject] = useState(initial.subject ?? '');
  const [bio, setBio] = useState(initial.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try { await teacherApply(name, phone, subject, bio); onDone(); } catch (err) { setMsg(say(err)); } finally { setBusy(false); }
  };
  return (
    <Stage title="Apply to teach" sub={rejected ? 'Your last application was not accepted. You may update it and apply again.' : 'Tell us about yourself'}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <input aria-label="Full name" className={field} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={80} required />
        <input aria-label="Phone number" type="tel" className={field} placeholder="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} minLength={6} maxLength={20} required />
        <input aria-label="What you teach" className={field} placeholder="What you teach (example: Tajweed)" value={subject} onChange={(e) => setSubject(e.target.value)} minLength={2} maxLength={80} required />
        <textarea aria-label="About you" className={field} rows={3} placeholder="About you (optional)" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={500} />
        {msg && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Send application'}</button>
      </form>
      <button type="button" onClick={onOut} className="min-h-[44px] w-full text-sm font-semibold text-slate-600">Sign out</button>
    </Stage>
  );
}

function Pending({ onRefresh, onOut }: { onRefresh: () => void; onOut: () => void }) {
  return (
    <Stage title="Application received" sub="The owner will review it soon.">
      <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><Clock className="mt-0.5 h-4 w-4 shrink-0" /> You can use the teacher dashboard as soon as you are approved. Come back and tap Check again.</p>
      <button type="button" onClick={onRefresh} className={primary}>Check again</button>
      <button type="button" onClick={onOut} className="min-h-[44px] w-full text-sm font-semibold text-slate-600">Sign out</button>
    </Stage>
  );
}

const TABS = [['home', 'Home', Home], ['plan', 'Plan', Crown], ['profile', 'Profile', User]] as const;

function Dashboard({ email, status, onOut, onChanged }: { email: string; status: TeacherStatus; onOut: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('home');
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [phone, setPhone] = useState(status.phone ?? '');
  const [subject, setSubject] = useState(status.subject ?? '');
  const [bio, setBio] = useState(status.bio ?? '');
  const [note, setNote] = useState('');
  useEffect(() => { plansAndStatus('teacher').then(setPlan, () => setPlan(null)); }, [tab]);
  const days = plan?.current ? Math.max(0, Math.ceil((Date.parse(plan.current.endsAt) - Date.now()) / 86400000)) : 0;

  return (
    <div className="authaly-dash flex min-h-screen flex-col text-[#0A0D14]">
      <header className="authaly-glass-bar sticky top-0 z-20 flex h-16 items-center justify-between px-4">
        <div className="flex items-center gap-2"><BrandLogo alt="" width={36} height={36} className="h-9 w-9" /><span className="font-extrabold tracking-wide"><BrandName /> Teacher</span></div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button type="button" aria-label="Sign out" onClick={onOut} className="flex h-10 w-10 items-center justify-center text-slate-600"><LogOut className="h-5 w-5" /></button>
        </div>
      </header>
      <MaintenanceBanner />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 pb-24">
        {tab === 'home' && (
          <>
            <div className="authaly-hero">
              <p className="text-xs font-semibold uppercase tracking-widest text-white/70">Welcome</p>
              <h2 className="text-2xl font-extrabold">{status.fullName}</h2>
              <p className="flex items-center gap-1 text-sm text-white/80"><BadgeCheck className="h-4 w-4" /> Approved teacher · {status.subject}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="authaly-glass authaly-stat p-4"><Crown className="h-6 w-6 text-[#0055FF]" /><p className="mt-2 text-xl font-extrabold">{plan === null ? '–' : plan.current ? plan.current.name : 'No plan'}</p><p className="text-xs text-slate-600">{plan?.current ? `${days} days left` : 'Choose a plan'}</p></div>
              <div className="authaly-glass authaly-stat p-4"><User className="h-6 w-6 text-[#0055FF]" /><p className="truncate text-sm font-extrabold">{email}</p><p className="text-xs text-slate-600">Your account</p></div>
            </div>
            {plan?.pending && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Your {plan.pending.name} payment of {naira(plan.pending.amount)} is waiting for the owner to confirm. Reference {plan.pending.reference}.</p>}
            <p className="authaly-glass p-4 text-sm">Live classes, student chat and materials for teachers are being prepared and need their own safe permissions. Until they are ready, your administrator runs live classes. Your plan and profile work now.</p>
          </>
        )}
        {tab === 'plan' && <Subscription audience="teacher" />}
        {tab === 'profile' && (
          <form className="authaly-glass space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); setNote(''); teacherUpdateProfile(phone, subject, bio).then(() => { setNote('Profile saved.'); onChanged(); }, (err) => setNote(say(err))); }}>
            <h3 className="font-bold">My profile</h3>
            <p className="text-sm text-slate-600">{status.fullName} · {email}</p>
            <input aria-label="Phone number" className={field} value={phone} onChange={(e) => setPhone(e.target.value)} minLength={6} maxLength={20} required />
            <input aria-label="What you teach" className={field} value={subject} onChange={(e) => setSubject(e.target.value)} minLength={2} maxLength={80} required />
            <textarea aria-label="About you" className={field} rows={3} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={500} />
            {note && <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm">{note}</p>}
            <button type="submit" className={primary}>Save profile</button>
          </form>
        )}
      </main>
      <nav className="authaly-glass-bar fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 pb-1" aria-label="Teacher sections">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex min-h-[58px] flex-col items-center justify-center gap-1 text-[10px] ${tab === id ? 'font-bold text-[#0055FF]' : 'text-slate-500'}`}>
            <span className={`rounded-2xl px-3 py-1 ${tab === id ? 'authaly-nav-active' : ''}`}><Icon className="h-5 w-5" /></span>{label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export const TeacherPortal: React.FC = () => {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'auth' } | { kind: 'in'; email: string; status: TeacherStatus }>({ kind: 'loading' });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const u = await currentTeacherUser();
      if (!u) return setState({ kind: 'auth' });
      const status = await myTeacherStatus();
      setState({ kind: 'in', email: u.email, status: status.fullName ? status : { ...status, fullName: u.fullName } });
    } catch (e) {
      setError(say(e));
      setState({ kind: 'auth' });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const out = async () => { await teacherSignOut(); setState({ kind: 'auth' }); };

  if (state.kind === 'loading') return <div className="authaly-chat-bg flex min-h-screen items-center justify-center"><LogoLoader light label="Loading…" /></div>;
  if (state.kind === 'auth') return <><TeacherAuth onDone={() => void load()} />{error && <p role="alert" className="fixed inset-x-4 bottom-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}</>;
  const { status, email } = state;
  if (status.status === 'approved') return <Dashboard email={email} status={status} onOut={() => void out()} onChanged={() => void load()} />;
  if (status.status === 'pending') return <Pending onRefresh={() => void load()} onOut={() => void out()} />;
  return <Apply initial={status} rejected={status.status === 'rejected'} onDone={() => void load()} onOut={() => void out()} />;
};

export default TeacherPortal;
