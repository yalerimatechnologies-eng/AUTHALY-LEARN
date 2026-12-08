import { ThemeToggle } from '../components/ThemeToggle';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  Activity, ClipboardList, Download, Eye, EyeOff, Gauge, GraduationCap, ImagePlus, Loader2, Lock, LogOut, Megaphone, Palette, ShieldCheck, Smartphone, UserCircle, Wallet, Wrench,
} from 'lucide-react';
import {
  OWNER_PATH, ownerAudit, ownerOverview, ownerRestore, ownerSignIn, ownerSignOut, ownerVerify,
  type AuditRow, type OwnerOverview, type OwnerStep,
} from '../services/ownerService';
import { FEATURES, type Status } from '../data/featureInventory';
import { BrandLogo } from '../components/Brand';

const input = 'authaly-input min-h-[48px] w-full rounded-xl px-3 text-base text-[#0A0D14]';
const primary = 'authaly-btn-3d min-h-[48px] w-full rounded-xl px-5 text-sm font-bold text-white disabled:opacity-50';
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function OwnerLogin({ onReady }: { onReady: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [step, setStep] = useState<OwnerStep | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await task();
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };

  const signIn = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const next = await ownerSignIn(email, password);
      setPassword('');
      if (next.stage === 'READY') onReady(next.email);
      else setStep(next);
    });
  };

  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!step || step.stage === 'READY') return;
    void run(async () => {
      await ownerVerify(step.factorId, code, step.stage === 'MFA_ENROLL');
      onReady(step.email);
    });
  };

  return (
    <div className="authaly-silver-stage relative flex min-h-screen items-center justify-center overflow-hidden p-4">
      <div className="authaly-glass-card-3d w-full max-w-sm space-y-5 rounded-[28px] p-6 text-[#0A0D14]">
        <BrandLogo alt="" className="mx-auto h-20 w-auto" />
        <div className="text-center">
          <h1 className="text-xl font-extrabold tracking-wide">Nexa Entry</h1>
          <p className="text-xs font-semibold text-slate-500">Owner maintenance</p>
        </div>

        {!step ? (
          <form onSubmit={signIn} className="space-y-3">
            <input className={input} type="email" autoComplete="username" aria-label="Owner email" placeholder="Email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <div className="relative">
              <input className={`${input} pr-12`} type={show ? 'text' : 'password'} autoComplete="current-password" aria-label="Password" placeholder="Password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" onClick={() => setShow(!show)}>
                {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            <button className={primary} disabled={busy}>{busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Continue'}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-3">
            {step.stage === 'MFA_ENROLL' && (
              <>
                <p className="text-center text-sm font-semibold">Scan this with your authenticator app</p>
                <img src={step.qr} alt="QR code for your authenticator app" className="mx-auto rounded-xl" />
                <p className="break-all text-center text-xs text-slate-600">Or type this key by hand:<br /><b>{step.secret}</b></p>
              </>
            )}
            {step.stage === 'MFA_CHALLENGE' && <p className="text-center text-sm font-semibold">Enter the code from your authenticator app</p>}
            <input className={`${input} text-center tracking-[0.5em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="6-digit code" placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button className={primary} disabled={busy || code.length !== 6}>{busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Verify'}</button>
          </form>
        )}
        {problem && <p role="alert" className="text-center text-sm font-semibold text-red-700">{problem}</p>}
        <p className="flex items-center justify-center gap-1 text-[11px] text-slate-500"><Lock className="h-3 w-3" /> Protected. Every entry is recorded.</p>
      </div>
    </div>
  );
}

const Skeleton = () => (
  <div role="status" aria-label="Loading" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {Array.from({ length: 8 }, (_, i) => <div key={i} className="authaly-skeleton h-24 rounded-3xl" />)}
  </div>
);

function Overview() {
  const [data, setData] = useState<OwnerOverview | null>(null);
  const [problem, setProblem] = useState('');
  const load = useCallback(() => {
    setProblem('');
    ownerOverview().then(setData, (e) => setProblem(/schema cache|does not exist|Could not find/i.test(message(e)) ? 'The owner database file has not been run yet.' : message(e)));
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (problem) return <p role="alert" className="authaly-glass p-5 text-sm font-semibold text-red-700">{problem} <button type="button" className="underline" onClick={load}>Retry</button></p>;
  if (!data) return <Skeleton />;
  const tiles: Array<[string, string | number, string]> = [
    ['Students', data.students, ''], ['Teachers', data.teachers, ''],
    ['Online now', data.online, 'Last 5 minutes'], ['Live class', data.live ? `On (${data.liveMode ?? 'audio'})` : 'Off', ''],
    ['Chat', data.chatEnabled ? 'On' : 'Off', ''], ['Suspended', data.suspended, ''],
    ['Events, 24 hours', data.events24h, ''], ['Problems, 24 hours', data.problems24h, data.problems24h > 0 ? 'See the activity log' : ''],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="authaly-glass p-4">
          <p className="text-xs font-semibold text-slate-500">{label}</p>
          <p className="text-2xl font-extrabold">{value}</p>
          {note && <p className="text-[11px] text-slate-500">{note}</p>}
        </div>
      ))}
    </div>
  );
}

const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

function AuditLog() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    setRows(null);
    ownerAudit(offset, query).then((r) => { setRows(r); setProblem(''); }, (e) => { setProblem(message(e)); setRows([]); });
  }, [offset, query]);

  const exportCsv = () => {
    const lines = ['"Time","Who","Action","Where","IP","Result"', ...(rows ?? []).map((r) => [r.created_at, r.actor_email ?? '', r.action, r.target_resource, r.ip_address ?? '', r.outcome].map(cell).join(','))];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `authaly-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setOffset(0); setQuery(search.trim()); }}>
        <input aria-label="Search the log" className={`${input} !min-h-[44px]`} placeholder="Search action or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" aria-label="Download this page as CSV" disabled={!rows?.length} onClick={exportCsv} className="rounded-xl bg-white px-3 shadow disabled:opacity-40"><Download className="h-5 w-5" /></button>
      </form>
      {problem && <p role="alert" className="text-sm font-semibold text-red-700">{problem}</p>}
      {rows === null && <div role="status" aria-label="Loading" className="space-y-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="authaly-skeleton h-14 rounded-2xl" />)}</div>}
      {rows?.length === 0 && !problem && <p className="authaly-glass p-6 text-center text-sm text-slate-500">No events found.</p>}
      {rows?.map((r) => (
        <div key={r.id} className="authaly-glass flex items-start gap-3 p-3 text-sm">
          <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${r.outcome === 'success' ? 'bg-emerald-500' : 'bg-red-500'}`} aria-label={r.outcome} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{r.action}</p>
            <p className="truncate text-xs text-slate-600">{r.actor_email ?? 'unknown'} · {r.ip_address ?? 'no IP recorded'}</p>
          </div>
          <time className="shrink-0 text-[11px] text-slate-500" dateTime={r.created_at}>{new Date(r.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time>
        </div>
      ))}
      <div className="flex justify-between">
        <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="rounded-xl bg-white px-4 py-2 text-sm font-bold shadow disabled:opacity-40">Newer</button>
        <button type="button" disabled={(rows?.length ?? 0) < 50} onClick={() => setOffset(offset + 50)} className="rounded-xl bg-white px-4 py-2 text-sm font-bold shadow disabled:opacity-40">Older</button>
      </div>
    </div>
  );
}

function Plan() {
  const count = (s: Status) => FEATURES.filter((f) => f.status === s).length;
  const areas = [...new Set(FEATURES.map((f) => f.area))];
  const badge: Record<Status, string> = { built: 'bg-emerald-100 text-emerald-800', partial: 'bg-amber-100 text-amber-800', planned: 'bg-slate-200 text-slate-700' };
  return (
    <div className="space-y-4">
      <p className="authaly-glass p-4 text-sm">
        <b>{FEATURES.length}</b> real capabilities listed. <b>{count('built')}</b> built, <b>{count('partial')}</b> partly built, <b>{count('planned')}</b> not built yet.
        The 200 target is not reached: I list only things that are really needed, not split-up fillers. Tested "sandbox" means tried on test data, not yet on your live site.
      </p>
      {areas.map((a) => (
        <section key={a} className="authaly-glass space-y-1 p-4">
          <h3 className="font-bold">{a}</h3>
          {FEATURES.filter((f) => f.area === a).map((f) => (
            <div key={f.name} className="flex items-start gap-2 border-t border-slate-200 py-1.5 text-sm">
              <span className="min-w-0 flex-1"><b>{f.name}</b><span className="block text-xs text-slate-500">{f.purpose} · needs {f.needs} · access {f.permission}</span></span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge[f.status]}`}>{f.status}</span>
              <span className="w-16 text-right text-[10px] text-slate-500">{f.tested}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

const OwnerAppearance = React.lazy(() => import('../components/dashboard/OwnerAppearance').then((m) => ({ default: m.OwnerAppearance })));
const OwnerBranding = React.lazy(() => import('../components/dashboard/OwnerBranding').then((m) => ({ default: m.OwnerBranding })));
const OwnerBroadcast = React.lazy(() => import('../components/dashboard/OwnerNotices').then((m) => ({ default: m.OwnerBroadcast })));
const OwnerMaintenance = React.lazy(() => import('../components/dashboard/OwnerNotices').then((m) => ({ default: m.OwnerMaintenance })));
const OwnerReleases = React.lazy(() => import('../components/dashboard/OwnerReleases').then((m) => ({ default: m.OwnerReleases })));
const OwnerPayments = React.lazy(() => import('../components/dashboard/OwnerBilling').then((m) => ({ default: m.OwnerPayments })));
const OwnerTeachers = React.lazy(() => import('../components/dashboard/OwnerBilling').then((m) => ({ default: m.OwnerTeachers })));
const TABS = [['overview', 'Overview', Gauge], ['appearance', 'Appearance', Palette], ['branding', 'Branding', ImagePlus], ['broadcast', 'Posts', Megaphone], ['maintenance', 'Maintenance', Wrench], ['releases', 'Releases', Smartphone], ['payments', 'Payments', Wallet], ['teachers', 'Teachers', GraduationCap], ['activity', 'Activity', Activity], ['plan', 'Plan', ClipboardList]] as const;

function OwnerDashboard({ email, onOut }: { email: string; onOut: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('overview');
  const [menu, setMenu] = useState(false);
  return (
    <div className="authaly-dash flex min-h-screen flex-col text-[#0A0D14]">
      <header className="authaly-glass-bar sticky top-0 z-20 flex h-16 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <BrandLogo alt="" className="h-9 w-auto" />
          <span className="font-extrabold tracking-wide">Nexa Entry</span>
          <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 sm:flex"><ShieldCheck className="h-3.5 w-3.5" /> Verified</span>
        </div>
        <div className="relative flex items-center gap-1">
          <ThemeToggle />
          <button type="button" aria-label="Owner account" aria-expanded={menu} onClick={() => setMenu(!menu)}><UserCircle className="h-8 w-8 text-[#0055FF]" /></button>
          {menu && (
            <div className="authaly-glass absolute right-0 top-11 z-30 w-64 space-y-2 bg-white p-4 text-sm">
              <p className="break-all font-bold">{email}</p>
              <button type="button" onClick={onOut} className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-2 font-bold text-red-700"><LogOut className="h-4 w-4" /> Sign out</button>
            </div>
          )}
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-5xl flex-1 gap-4 p-4 pb-24 lg:pb-4">
        <nav className="hidden w-48 shrink-0 space-y-1 lg:block" aria-label="Owner sections">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ${tab === id ? 'authaly-nav-active text-[#0055FF]' : 'text-slate-600'}`}><Icon className="h-5 w-5" />{label}</button>
          ))}
        </nav>
        <main className="min-w-0 flex-1">
          <h1 className="mb-3 text-lg font-bold">{TABS.find(([id]) => id === tab)?.[1]}</h1>
          {tab === 'overview' && <Overview />}
          {tab === 'appearance' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerAppearance /></Suspense>}
          {tab === 'branding' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerBranding /></Suspense>}
          {tab === 'broadcast' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerBroadcast /></Suspense>}
          {tab === 'maintenance' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerMaintenance /></Suspense>}
          {tab === 'releases' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerReleases /></Suspense>}
          {tab === 'payments' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerPayments /></Suspense>}
          {tab === 'teachers' && <Suspense fallback={<div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading" />}><OwnerTeachers /></Suspense>}
          {tab === 'activity' && <AuditLog />}
          {tab === 'plan' && <Plan />}
        </main>
      </div>
      <nav className="authaly-glass-bar fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto pb-1 lg:hidden [&>button]:min-w-[76px] [&>button]:flex-1" aria-label="Owner sections">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex min-h-[58px] flex-col items-center justify-center gap-1 text-[10px] ${tab === id ? 'font-bold text-[#0055FF]' : 'text-slate-500'}`}>
            <span className={`rounded-2xl px-3 py-1 ${tab === id ? 'authaly-nav-active' : ''}`}><Icon className="h-5 w-5" /></span>{label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export const OwnerPortal: React.FC = () => {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    ownerRestore().then(setEmail, () => setEmail(null));
  }, []);
  if (email === undefined) {
    return <div className="authaly-silver-stage flex min-h-screen items-center justify-center p-6"><div className="authaly-skeleton h-40 w-full max-w-sm rounded-[28px]" role="status" aria-label="Loading" /></div>;
  }
  if (!email) return <OwnerLogin onReady={setEmail} />;
  return <OwnerDashboard email={email} onOut={() => void ownerSignOut().finally(() => { window.location.assign(OWNER_PATH); })} />;
};
