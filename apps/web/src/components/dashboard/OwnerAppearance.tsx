import { confirmDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, History, RotateCcw, Save, Send } from 'lucide-react';
import { ownerConfigGet, ownerConfigPublish, ownerConfigRollback, ownerConfigSave, type ConfigVersion } from '../../services/ownerService';
import { CARD_IDS, DEFAULT_CONFIG, TAB_IDS, previewConfig, refreshSiteConfig, sanitize, type SiteConfig } from '../../services/siteConfig';

// Same maths as the database, so the owner is warned before saving. The database still has the final say.
const lum = (hex: string) => {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
function check(c: SiteConfig): string | null {
  if (contrast(c.colors.text, c.colors.bg) < 4.5) return 'Text and background are too close in colour.';
  if (contrast(c.colors.text, c.colors.surface) < 4.5) return 'Text and card colour are too close.';
  if (contrast(c.colors.accent, c.colors.surface) < 3) return 'The accent colour is too faint on cards.';
  if (contrast('#FFFFFF', c.colors.accent) < 3) return 'White button text would be hard to read on this accent.';
  if (c.maintenance.on && !c.maintenance.message.trim()) return 'Write the maintenance message before turning it on.';
  return null;
}

const field = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';
const box = 'space-y-3 rounded-2xl border border-silver-200 bg-white p-4';
const swatch = (label: string, value: string, onChange: (v: string) => void) => (
  <label key={label} className="block text-sm font-semibold">{label}
    <span className="mt-1 flex items-center gap-2">
      <input aria-label={`${label} colour`} type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-10 w-12 rounded-lg border border-silver-300 bg-transparent p-0" />
      <input aria-label={`${label} code`} value={value} maxLength={7} onChange={(e) => onChange(e.target.value.toUpperCase())} className={`${field} mt-0 w-28 font-mono`} />
    </span>
  </label>
);

export const OwnerAppearance: React.FC = () => {
  const [cfg, setCfg] = useState<SiteConfig | null>(null);
  const [saved, setSaved] = useState('');
  const [history, setHistory] = useState<ConfigVersion[]>([]);
  const [live, setLive] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [onPage, setOnPage] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await ownerConfigGet();
      const start = sanitize(r.draft ?? r.published?.config ?? r.defaults);
      setCfg(start);
      setSaved(JSON.stringify(start));
      setHistory(r.history);
      setLive(r.published?.id ?? null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load the settings.' });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => previewConfig(null), []);

  const problem = useMemo(() => (cfg ? check(cfg) : null), [cfg]);
  const dirty = cfg !== null && JSON.stringify(cfg) !== saved;
  const update = (fn: (c: SiteConfig) => SiteConfig) => setCfg((c) => {
    if (!c) return c;
    const next = fn(c);
    if (onPage) previewConfig(next);
    return next;
  });

  const togglePage = () => {
    const next = !onPage;
    setOnPage(next);
    previewConfig(next ? cfg : null);
  };

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await task() });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () => run(async () => {
    if (!cfg) return '';
    if (problem) throw new Error(problem);
    await ownerConfigSave(cfg);
    setSaved(JSON.stringify(cfg));
    return 'Draft saved. Nobody sees it yet.';
  });
  const publish = () => run(async () => {
    if (!cfg) return '';
    if (problem) throw new Error(problem);
    if (!(await confirmDialog({ title: 'Publish these settings?', message: 'Every student and teacher will see them.', confirmLabel: 'Publish' }))) return 'Cancelled. Nothing changed.';
    await ownerConfigSave(cfg);
    const v = await ownerConfigPublish(note.trim());
    setSaved(JSON.stringify(cfg));
    setNote('');
    await refreshSiteConfig();
    await load();
    return `Published as version ${v}. Devices pick it up when they open the app or within 5 minutes.`;
  });
  const rollback = (h: ConfigVersion) => run(async () => {
    if (!(await confirmDialog({ title: `Go back to version ${h.id}?`, message: 'It becomes the live look for everyone.', confirmLabel: 'Go back' }))) return 'Cancelled. Nothing changed.';
    await ownerConfigRollback(h.id);
    await refreshSiteConfig();
    await load();
    return `Went back to version ${h.id}.`;
  });
  const restoreDefaults = async () => {
    if (!(await confirmDialog({ title: 'Restore the original look?', message: 'Every setting goes back to the original Authaly look. This only changes your draft until you publish.', confirmLabel: 'Restore' }))) return;
    // The name, logo and footer have their own tab and are not touched here.
    const reset = { ...DEFAULT_CONFIG, brand: cfg ? cfg.brand : DEFAULT_CONFIG.brand };
    setCfg(reset);
    if (onPage) previewConfig(reset);
    setMsg({ ok: true, text: 'Original settings loaded into the draft. Publish to use them.' });
  };

  if (!cfg) return msg ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg.text}</p> : <div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading settings" />;

  const c = cfg.colors;
  const move = (id: string, dir: -1 | 1) => update((x) => {
    const o = [...x.student.cardOrder]; const i = o.indexOf(id); const j = i + dir;
    if (j < 0 || j >= o.length) return x;
    [o[i], o[j]] = [o[j], o[i]];
    return { ...x, student: { ...x.student, cardOrder: o } };
  });
  const hide = (id: string) => update((x) => {
    const h = x.student.cardsHidden.includes(id) ? x.student.cardsHidden.filter((k) => k !== id) : [...x.student.cardsHidden, id];
    return h.length >= CARD_IDS.length ? x : { ...x, student: { ...x.student, cardsHidden: h } };
  });

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-white p-3 text-sm">
        {live ? `Live now: version ${live}.` : 'Nothing published yet. Everyone sees the original look.'}{' '}
        {dirty ? <b className="text-amber-700">You have changes that are not saved.</b> : 'No unsaved changes.'}
      </p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{problem}</p>}

      <section className={box} aria-label="Preview">
        <h3 className="font-bold">Preview</h3>
        <div className="space-y-2 rounded-xl p-3" style={{ background: c.bg, color: c.text, border: `1px solid ${c.border}` }}>
          <div className="space-y-2 p-3" style={{ background: c.surface, border: `1px solid ${c.border}`, borderRadius: cfg.shape.cardRadius, boxShadow: cfg.shape.shadow === 'none' ? 'none' : cfg.shape.shadow === 'deep' ? '0 18px 30px -14px rgba(6,18,43,0.6)' : '0 8px 16px -10px rgba(6,18,43,0.4)', fontSize: `${cfg.type.scale}rem` }}>
            <p className="font-bold">{cfg.student.headline}</p>
            <p style={{ color: c.accent }}>Accent colour text</p>
            <button type="button" tabIndex={-1} className="px-4 py-2 text-sm font-bold text-white" style={{ background: c.accent, borderRadius: cfg.shape.buttonRadius }}>A button</button>
            <div className="h-4 w-40" style={{ borderRadius: 6, background: cfg.skeleton.style === 'sweep' ? `linear-gradient(100deg, ${cfg.skeleton.base} 40%, ${cfg.skeleton.highlight} 50%, ${cfg.skeleton.base} 60%) 0 0 / 200% 100%` : cfg.skeleton.base, animation: cfg.skeleton.style === 'sweep' ? `authaly-sweep ${cfg.skeleton.seconds}s linear infinite` : cfg.skeleton.style === 'pulse' ? `authaly-pulse ${cfg.skeleton.seconds}s ease-in-out infinite` : 'none' }} />
          </div>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={onPage} onChange={togglePage} className="h-5 w-5" /> Show this draft on this whole page (only for you, until you turn it off)
        </label>
        <p className="text-xs text-slate-500">The dark theme keeps its own colours. These colours apply to the light theme.</p>
      </section>

      <section className={box} aria-label="Colours">
        <h3 className="font-bold">Colours</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {swatch('Page background', c.bg, (v) => update((x) => ({ ...x, colors: { ...x.colors, bg: v } })))}
          {swatch('Card surface', c.surface, (v) => update((x) => ({ ...x, colors: { ...x.colors, surface: v } })))}
          {swatch('Text', c.text, (v) => update((x) => ({ ...x, colors: { ...x.colors, text: v } })))}
          {swatch('Borders', c.border, (v) => update((x) => ({ ...x, colors: { ...x.colors, border: v } })))}
          {swatch('Accent (buttons, links)', c.accent, (v) => update((x) => ({ ...x, colors: { ...x.colors, accent: v } })))}
        </div>
      </section>

      <section className={box} aria-label="Loading placeholders">
        <h3 className="font-bold">Loading placeholders</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {swatch('Base colour', cfg.skeleton.base, (v) => update((x) => ({ ...x, skeleton: { ...x.skeleton, base: v } })))}
          {swatch('Shine colour', cfg.skeleton.highlight, (v) => update((x) => ({ ...x, skeleton: { ...x.skeleton, highlight: v } })))}
          <label className="block text-sm font-semibold">Style
            <select className={field} value={cfg.skeleton.style} onChange={(e) => update((x) => ({ ...x, skeleton: { ...x.skeleton, style: e.target.value as SiteConfig['skeleton']['style'] } }))}>
              <option value="sweep">Moving shine</option><option value="pulse">Soft pulse</option><option value="still">Still</option>
            </select>
          </label>
          <label className="block text-sm font-semibold">Speed: {cfg.skeleton.seconds}s per cycle
            <input type="range" min={0.6} max={4} step={0.1} value={cfg.skeleton.seconds} onChange={(e) => update((x) => ({ ...x, skeleton: { ...x.skeleton, seconds: Number(e.target.value) } }))} className="mt-2 w-full" />
          </label>
        </div>
      </section>

      <section className={box} aria-label="Shape and text">
        <h3 className="font-bold">Cards, buttons and text</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Card corners: {cfg.shape.cardRadius}
            <input type="range" min={0} max={32} value={cfg.shape.cardRadius} onChange={(e) => update((x) => ({ ...x, shape: { ...x.shape, cardRadius: Number(e.target.value) } }))} className="mt-2 w-full" />
          </label>
          <label className="block text-sm font-semibold">Button corners: {cfg.shape.buttonRadius}
            <input type="range" min={0} max={32} value={cfg.shape.buttonRadius} onChange={(e) => update((x) => ({ ...x, shape: { ...x.shape, buttonRadius: Number(e.target.value) } }))} className="mt-2 w-full" />
          </label>
          <label className="block text-sm font-semibold">Card shadow
            <select className={field} value={cfg.shape.shadow} onChange={(e) => update((x) => ({ ...x, shape: { ...x.shape, shadow: e.target.value as SiteConfig['shape']['shadow'] } }))}>
              <option value="none">None</option><option value="soft">Soft</option><option value="deep">Deep</option>
            </select>
          </label>
          <label className="block text-sm font-semibold">Text size: {Math.round(cfg.type.scale * 100)}%
            <input type="range" min={0.9} max={1.2} step={0.05} value={cfg.type.scale} onChange={(e) => update((x) => ({ ...x, type: { scale: Number(e.target.value) } }))} className="mt-2 w-full" />
          </label>
        </div>
      </section>

      <section className={box} aria-label="Student home">
        <h3 className="font-bold">Student home page</h3>
        <label className="block text-sm font-semibold">Headline
          <input className={field} maxLength={60} value={cfg.student.headline} onChange={(e) => update((x) => ({ ...x, student: { ...x.student, headline: e.target.value } }))} />
        </label>
        <p className="text-sm font-semibold">Cards: order and visibility</p>
        <ul className="space-y-1">
          {cfg.student.cardOrder.map((id, i) => {
            const hidden = cfg.student.cardsHidden.includes(id);
            return (
              <li key={id} className="flex items-center gap-2 rounded-xl border border-silver-200 px-3 py-1">
                <span className={`min-w-0 flex-1 text-sm ${hidden ? 'text-slate-400 line-through' : ''}`}>{CARD_IDS.find(([k]) => k === id)?.[1]}</span>
                <button type="button" aria-label={`Move ${id} up`} disabled={i === 0} onClick={() => move(id, -1)} className="flex h-10 w-10 items-center justify-center disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" aria-label={`Move ${id} down`} disabled={i === cfg.student.cardOrder.length - 1} onClick={() => move(id, 1)} className="flex h-10 w-10 items-center justify-center disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" aria-label={hidden ? `Show ${id}` : `Hide ${id}`} aria-pressed={!hidden} onClick={() => hide(id)} className="flex h-10 w-10 items-center justify-center">{hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </li>
            );
          })}
        </ul>
        <p className="text-sm font-semibold">Menu names (student app)</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TAB_IDS.map(([id, label]) => (
            <label key={id} className="block text-xs font-semibold">{label}
              <input className={field} maxLength={14} value={cfg.student.labels[id] ?? label} onChange={(e) => update((x) => ({ ...x, student: { ...x.student, labels: { ...x.student.labels, [id]: e.target.value } } }))} />
            </label>
          ))}
        </div>
      </section>

      <section className={box} aria-label="Maintenance notice">
        <h3 className="font-bold">Maintenance notice</h3>
        <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={cfg.maintenance.on} onChange={(e) => update((x) => ({ ...x, maintenance: { ...x.maintenance, on: e.target.checked } }))} className="h-5 w-5" /> Show a notice at the top of the student and teacher apps
        </label>
        <label className="block text-sm font-semibold">Message
          <input className={field} maxLength={200} value={cfg.maintenance.message} onChange={(e) => update((x) => ({ ...x, maintenance: { ...x.maintenance, message: e.target.value } }))} placeholder="Example: Short maintenance tonight at 10 PM." />
        </label>
      </section>

      <section className={box} aria-label="Save and publish">
        <label className="block text-sm font-semibold">Note for this version (optional)
          <input className={field} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: Green theme for Ramadan" />
        </label>
        <div className="grid gap-2 sm:grid-cols-4">
          <button type="button" disabled={busy || !dirty} onClick={() => void saveDraft()} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-silver-100 font-bold disabled:opacity-50"><Save className="h-4 w-4" /> Save draft</button>
          <button type="button" disabled={busy || Boolean(problem)} onClick={() => void publish()} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0055FF] font-bold text-white disabled:opacity-50"><Send className="h-4 w-4" /> Publish</button>
          <button type="button" disabled={busy} onClick={() => void load()} className="min-h-[48px] rounded-xl bg-silver-100 font-bold">Discard changes</button>
          <button type="button" disabled={busy} onClick={restoreDefaults} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-silver-100 font-bold"><RotateCcw className="h-4 w-4" /> Original look</button>
        </div>
      </section>

      <section className={box} aria-label="Version history">
        <h3 className="flex items-center gap-2 font-bold"><History className="h-4 w-4" /> Version history</h3>
        {history.length === 0 && <p className="text-sm text-slate-500">Nothing has been published yet.</p>}
        {history.map((h) => (
          <div key={h.id} className="flex items-center gap-2 border-t border-silver-200 py-2 text-sm">
            <span className="min-w-0 flex-1"><b>Version {h.id}</b>{h.current && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">LIVE</span>}
              <span className="block truncate text-xs text-slate-500">{new Date(h.at).toLocaleString()} · {h.by ?? 'unknown'}{h.note ? ` · ${h.note}` : ''}</span></span>
            {!h.current && <button type="button" disabled={busy} onClick={() => void rollback(h)} className="min-h-[40px] rounded-xl bg-silver-100 px-3 text-xs font-bold">Go back to this</button>}
          </div>
        ))}
      </section>
    </div>
  );
};

export default OwnerAppearance;
