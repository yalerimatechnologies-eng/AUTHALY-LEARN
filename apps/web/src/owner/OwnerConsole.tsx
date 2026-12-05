import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2, AlertCircle, FileText, GraduationCap, HelpCircle, LayoutDashboard, LogOut,
  MessageSquare, Palette, RefreshCw, ShieldCheck, UserX, Users,
} from 'lucide-react';
import { DEFAULT_THEME, themeErrors, themeVars, type Theme } from '../services/theme';
import { loadDesign, loadOverview, publishDesign, saveDraft, type DesignState, type Overview } from './ownerService';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
// Only sections that work are listed.
const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'design', label: 'Design', icon: Palette },
] as const;
type Section = (typeof SECTIONS)[number]['id'];

export const OverviewSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading">
    <i className="ow-skel ow-skel-title" />
    <div className="ow-tiles">{Array.from({ length: 7 }, (_, i) => <i key={i} className="ow-skel ow-skel-tile" />)}</div>
    <div className="ow-cols"><i className="ow-skel ow-skel-block" /><i className="ow-skel ow-skel-block" /></div>
  </div>
);

const OverviewView: React.FC = () => {
  const [data, setData] = useState<Overview | null>(null);
  const [ms, setMs] = useState(0);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    setData(null);
    const started = performance.now();
    loadOverview().then((o) => { setData(o); setMs(Math.round(performance.now() - started)); }).catch((e) => setError(message(e)));
  }, []);
  useEffect(load, [load]);

  if (error) return <div role="alert"><p className="ow-error">{error}</p><button type="button" className="ow-btn" onClick={load}>Try again</button></div>;
  if (!data) return <OverviewSkeleton />;
  const tiles = [
    { label: 'Students', n: data.accounts.student ?? 0, icon: GraduationCap },
    { label: 'Instructors', n: data.accounts.instructor ?? 0, icon: Users },
    { label: 'Administrators', n: data.accounts.super_admin ?? 0, icon: ShieldCheck },
    { label: 'Suspended', n: data.suspended, icon: UserX },
    { label: 'Quizzes', n: data.quizzes, icon: HelpCircle },
    { label: 'Materials', n: data.materials, icon: FileText },
    { label: 'Messages', n: data.messages, icon: MessageSquare },
  ];
  const missing = data.migrations.filter((m) => !m.applied).length;
  return (
    <>
      <div className="ow-head">
        <div>
          <h1>Platform overview</h1>
          <p className="ow-muted">Database answered in {ms} ms at {new Date(data.serverTime).toLocaleTimeString()}.</p>
        </div>
        <button type="button" className="ow-ghost" onClick={load}><RefreshCw size={16} /> Refresh</button>
      </div>
      <dl className="ow-tiles">
        {tiles.map(({ label, n, icon: Icon }) => (
          <div key={label} className="ow-tile">
            <dt><span className="ow-badge"><Icon size={18} /></span>{label}</dt>
            <dd>{n.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <div className="ow-cols">
        <section>
          <h2>Database migrations{missing ? `, ${missing} missing` : ''}</h2>
          <ul className="ow-panel ow-rows">
            {data.migrations.map((m) => (
              <li key={m.name}>
                <span>{m.name}</span>
                <strong className={`ow-state${m.applied ? '' : ' ow-bad'}`}>
                  {m.applied ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}{m.applied ? 'Applied' : 'Missing'}
                </strong>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Recent audit entries</h2>
          <ul className="ow-panel ow-rows">
            {data.audit.map((a, i) => <li key={i}><span>{a.action}</span><span className="ow-muted">{a.actor_email ?? 'unknown'}, {new Date(a.created_at).toLocaleString()}</span></li>)}
            {data.audit.length === 0 && <li>No entries yet.</li>}
          </ul>
        </section>
      </div>
    </>
  );
};

// Unpublished edits survive a refresh.
const EDITING = 'authaly.owner.editing';
const readEditing = (): Theme | null => {
  try {
    const t = JSON.parse(sessionStorage.getItem(EDITING) ?? 'null') as Theme | null;
    return t && typeof t.accent === 'string' && typeof t.surface === 'string' && typeof t.highlight === 'string' ? t : null;
  } catch { return null; }
};

const COLOURS = [['accent', 'Accent colour'], ['highlight', 'Highlight colour'], ['surface', 'Page background']] as const;

const DesignView: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const [state, setState] = useState<DesignState | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const problems = themeErrors(theme);
  const set = <K extends keyof Theme>(key: K, value: Theme[K]) => { setTheme((t) => ({ ...t, [key]: value })); setStatus(''); };

  const load = useCallback(async () => {
    const next = await loadDesign();
    setState(next);
    setTheme(readEditing() ?? next.draft ?? next.versions[0]?.theme ?? DEFAULT_THEME);
  }, []);
  useEffect(() => { load().catch((e) => setError(message(e))); }, [load]);

  useEffect(() => {
    if (!state) return;
    try { sessionStorage.setItem(EDITING, JSON.stringify(theme)); } catch { /* blocked */ }
  }, [state, theme]);

  const run = async (done: string, action: () => Promise<unknown>) => {
    setBusy(true); setError(''); setStatus('');
    try { await action(); setStatus(done); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const save = () => void run('Draft saved. Users do not see it until you publish.', () => saveDraft(theme));
  const publish = () => {
    if (!window.confirm('Publish this design to everyone?')) return;
    void run('Published. Users get it the next time they load Authaly.', async () => { await publishDesign(theme); await load(); });
  };

  if (!state) return error ? <p className="ow-error" role="alert">{error}</p> : (
    <div role="status" aria-label="Loading design settings">
      <i className="ow-skel ow-skel-title" />
      <div className="ow-split"><i className="ow-skel ow-skel-block" /><i className="ow-skel ow-skel-block" /></div>
    </div>
  );
  return (
    <>
      <h1>Design</h1>
      <p className="ow-muted">Applies to colours, card corners, text size and font in the student and administrator apps.</p>
      <div className="ow-split">
        <section className="ow-panel ow-form">
          {COLOURS.map(([key, label]) => (
            <label key={key}>{label}
              <span className="ow-colour">
                <input type="color" aria-label={`${label} picker`} value={/^#[0-9a-f]{6}$/i.test(theme[key]) ? theme[key] : '#000000'} onChange={(e) => set(key, e.target.value.toUpperCase())} />
                <input type="text" value={theme[key]} maxLength={7} onChange={(e) => set(key, e.target.value)} />
              </span>
            </label>
          ))}
          <label>Card corner radius: {theme.radius}px
            <input type="range" min={0} max={36} value={theme.radius} onChange={(e) => set('radius', Number(e.target.value))} />
          </label>
          <label>Base text size: {theme.fontSize}px
            <input type="range" min={14} max={19} value={theme.fontSize} onChange={(e) => set('fontSize', Number(e.target.value))} />
          </label>
          <label>Font
            <select value={theme.font} onChange={(e) => set('font', e.target.value as Theme['font'])}>
              <option value="system">System</option><option value="serif">Serif</option><option value="rounded">Rounded</option>
            </select>
          </label>
        </section>

        <section aria-label="Preview" className="ow-preview" style={problems.length ? undefined : ({ ...themeVars(theme), fontSize: theme.fontSize } as React.CSSProperties)}>
          <div className="ow-sample">
            <h3>Preview</h3>
            <p>Your next lesson starts here.</p>
            <a href="#preview" onClick={(e) => e.preventDefault()}>Open course</a>
            <div className="ow-bar"><i /></div>
            <button type="button" tabIndex={-1}>Continue</button>
          </div>
        </section>
      </div>

      {problems.map((p) => <p key={p} className="ow-error" role="alert">{p}</p>)}
      {error && <p className="ow-error" role="alert">{error}</p>}
      {status && <p className="ow-note" role="status">{status}</p>}
      <div className="ow-actions">
        <button type="button" className="ow-ghost" disabled={busy || problems.length > 0} onClick={save}>Save draft</button>
        <button type="button" className="ow-btn" disabled={busy || problems.length > 0} onClick={publish}>Publish</button>
        <button type="button" className="ow-link" onClick={() => setTheme(DEFAULT_THEME)}>Load original design</button>
      </div>

      <h2>Published versions</h2>
      <ul className="ow-panel ow-rows">
        {state.versions.map((v, i) => (
          <li key={v.version}>
            <span>Version {v.version}, {new Date(v.published_at).toLocaleString()}{i === 0 ? ' (live)' : ''}</span>
            <button type="button" className="ow-link" onClick={() => { setTheme(v.theme); setStatus(`Version ${v.version} loaded into the editor. Publish to restore it.`); }}>Restore</button>
          </li>
        ))}
        {state.versions.length === 0 && <li>Nothing published. The original design is live.</li>}
      </ul>
    </>
  );
};

export const OwnerConsole: React.FC<{ onSignOut: () => void }> = ({ onSignOut }) => {
  // The open section lives in the address, so refresh and Back keep your place.
  const fromHash = (): Section => (window.location.hash === '#design' ? 'design' : 'overview');
  const [section, setSection] = useState<Section>(fromHash);
  useEffect(() => {
    const sync = () => setSection(fromHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return (
    <div className="ow-console">
      <nav className="ow-nav" aria-label="Maintenance">
        <img src="/brand/autar-logo-192.webp" width="40" height="40" alt="Authaly" />
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => { window.location.hash = id; }}>
            <Icon size={18} /> <span>{label}</span>
          </button>
        ))}
        <button type="button" className="ow-out" aria-label="Sign out" onClick={onSignOut}><LogOut size={18} /> <span>Sign out</span></button>
      </nav>
      <main className="ow-main">{section === 'overview' ? <OverviewView /> : <DesignView />}</main>
    </div>
  );
};
