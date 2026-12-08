import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, RotateCcw, Save, Send, Upload } from 'lucide-react';
import { confirmDialog } from '../../services/dialog';
import { getSupabaseClient } from '../../services/authService';
import { ownerConfigGet, ownerConfigPublish, ownerConfigSave } from '../../services/ownerService';
import { DEFAULT_BRAND, DEFAULT_LOGO, footerLines, logoSrc, previewConfig, refreshSiteConfig, sanitize, type Brand, type FooterPlace, type SiteConfig } from '../../services/siteConfig';

const MAX_BYTES = 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
// eslint-disable-next-line no-control-regex
const BAD = /[<>\u0000-\u001f]/;
const PLACES: Array<[FooterPlace, string]> = [['login', 'Sign-in screens'], ['app', 'Inside the apps'], ['download', 'Download page'], ['maintenance', 'Maintenance screen']];
const field = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';
const box = 'space-y-3 rounded-2xl border border-silver-200 bg-white p-4';

/** Checks a brand before saving, so the owner sees the reason in plain words. The database checks again. */
export function brandProblem(b: Brand): string | null {
  const f = b.footer;
  if (b.name.trim().length < 1 || b.name.length > 40) return 'The application name must be 1 to 40 characters.';
  if (BAD.test(b.name)) return 'The application name cannot contain < or > or hidden characters.';
  if (f.poweredBy.trim().length < 1 || f.poweredBy.length > 40) return 'The "Powered by" text must be 1 to 40 characters.';
  if (f.company.trim().length < 1 || f.company.length > 80) return 'The company name must be 1 to 80 characters.';
  if (f.notice.length > 120) return 'The notice can be at most 120 characters.';
  if ([f.poweredBy, f.company, f.notice].some((t) => BAD.test(t))) return 'Footer text cannot contain < or > or hidden characters.';
  if (f.yearMode === 'fixed' && (!Number.isInteger(f.year) || f.year < 2000 || f.year > 2100)) return 'The year must be between 2000 and 2100.';
  return null;
}

function readSize(file: File): Promise<{ w: number; h: number }> {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('That file is not a picture this app can open.')); };
    img.src = url;
  });
}

export const OwnerBranding: React.FC = () => {
  const [cfg, setCfg] = useState<SiteConfig | null>(null);
  const [saved, setSaved] = useState('');
  const [live, setLive] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [onPage, setOnPage] = useState(false);
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await ownerConfigGet();
      const start = sanitize(r.draft ?? r.published?.config ?? r.defaults);
      setCfg(start);
      setSaved(JSON.stringify(start.brand));
      setLive(r.published?.id ?? null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load the settings.' });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => previewConfig(null), []);
  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.url); }, [pending]);

  const brand = cfg?.brand ?? DEFAULT_BRAND;
  const problem = useMemo(() => brandProblem(brand), [brand]);
  const dirty = cfg !== null && JSON.stringify(cfg.brand) !== saved;

  const update = (fn: (b: Brand) => Brand) => setCfg((c) => {
    if (!c) return c;
    const next = { ...c, brand: fn(c.brand) };
    if (onPage) previewConfig(sanitize(next));
    return next;
  });
  const togglePage = () => {
    const next = !onPage;
    setOnPage(next);
    previewConfig(next && cfg ? sanitize(cfg) : null);
  };

  const run = async (task: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await task() }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' }); }
    finally { setBusy(false); }
  };

  // Only the branding slice is written. Everything else comes from the freshest copy so another tab's edits are never overwritten.
  const writeBrand = async (): Promise<void> => {
    if (!cfg) return;
    const r = await ownerConfigGet();
    const base = sanitize(r.draft ?? r.published?.config ?? r.defaults);
    await ownerConfigSave({ ...base, brand: cfg.brand });
  };

  const pick = async (file: File | undefined) => {
    setMsg(null);
    if (!file) return;
    if (!TYPES[file.type]) { setMsg({ ok: false, text: 'Use a PNG, JPG or WebP picture.' }); return; }
    if (file.size > MAX_BYTES) { setMsg({ ok: false, text: `That picture is ${(file.size / 1024).toFixed(0)} KB. The limit is 1024 KB.` }); return; }
    try {
      const { w, h } = await readSize(file);
      if (w < 64 || h < 64) throw new Error(`The picture is ${w}×${h}. It must be at least 64×64.`);
      if (w > 4096 || h > 4096) throw new Error(`The picture is ${w}×${h}. It must be at most 4096×4096.`);
      if (w / h > 2 || h / w > 2) throw new Error('The picture is too wide or too tall. Use one that is close to square.');
      setPending({ file, url: URL.createObjectURL(file) });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not read that picture.' }); }
  };

  // The old file is never deleted, so a failed upload or a rollback always has something to go back to.
  const uploadLogo = () => run(async () => {
    if (!pending) return '';
    const { client } = getSupabaseClient();
    if (!client) throw new Error('Not connected to the server.');
    const path = `logos/logo-${Date.now()}.${TYPES[pending.file.type]}`;
    const { error } = await client.storage.from('branding').upload(path, pending.file, { contentType: pending.file.type, upsert: false, cacheControl: '31536000' });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    update((b) => ({ ...b, logo: path }));
    setPending(null);
    if (fileRef.current) fileRef.current.value = '';
    return 'Logo uploaded into your draft. Save or publish to use it.';
  });

  const saveDraft = () => run(async () => {
    if (problem) throw new Error(problem);
    await writeBrand();
    setSaved(JSON.stringify(brand));
    return 'Draft saved. Nobody sees it yet.';
  });
  const publish = () => run(async () => {
    if (problem) throw new Error(problem);
    if (!(await confirmDialog({ title: 'Publish the name, logo and footer?', message: 'Every student and teacher will see them.', confirmLabel: 'Publish' }))) return 'Cancelled. Nothing changed.';
    await writeBrand();
    const v = await ownerConfigPublish(note.trim() || 'Branding');
    setSaved(JSON.stringify(brand));
    setNote('');
    await refreshSiteConfig();
    await load();
    return `Published as version ${v}. Devices pick it up when they open the app or within 5 minutes.`;
  });

  const restore = async (what: 'all' | 'name' | 'logo' | 'footer') => {
    const label = { all: 'the name, logo and footer', name: 'the name', logo: 'the logo', footer: 'the footer' }[what];
    if (!(await confirmDialog({ title: `Restore ${label}?`, message: 'They go back to the original. This only changes your draft until you publish.', confirmLabel: 'Restore' }))) return;
    update((b) => ({
      name: what === 'all' || what === 'name' ? DEFAULT_BRAND.name : b.name,
      logo: what === 'all' || what === 'logo' ? DEFAULT_BRAND.logo : b.logo,
      footer: what === 'all' || what === 'footer' ? DEFAULT_BRAND.footer : b.footer,
    }));
    setMsg({ ok: true, text: 'Original loaded into the draft. Publish to use it.' });
  };

  if (!cfg) return msg ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg.text}</p> : <div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading settings" />;

  const lines = footerLines(brand);
  const f = brand.footer;
  const setFooter = (patch: Partial<Brand['footer']>) => update((b) => ({ ...b, footer: { ...b.footer, ...patch } }));

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-white p-3 text-sm">
        {live ? `Live now: version ${live}.` : 'Nothing published yet. Everyone sees the original branding.'}{' '}
        {dirty ? <b className="text-amber-700">You have changes that are not saved.</b> : 'No unsaved changes.'}
      </p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{problem}</p>}

      <section className={box} aria-label="Preview">
        <h3 className="font-bold">Preview</h3>
        <div className="space-y-3 rounded-xl border border-silver-200 bg-silver-50 p-4 text-center">
          <div className="flex items-center justify-center gap-3">
            <img src={pending?.url ?? logoSrc(brand)} alt="" className="h-12 w-12 object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO; }} />
            <span className="text-lg font-extrabold uppercase tracking-wide" data-testid="preview-name">{brand.name}</span>
          </div>
          <div className="text-xs text-slate-600" data-testid="preview-footer"><p>{lines.powered}</p><p>{lines.copyright}</p></div>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={onPage} onChange={togglePage} className="h-5 w-5" /> Show this draft on this whole page (only for you, until you turn it off)
        </label>
      </section>

      <section className={box} aria-label="Application name">
        <h3 className="font-bold">Application name</h3>
        <label className="block text-sm font-semibold">Name shown in headers, sign-in screens and the browser tab
          <input className={field} maxLength={40} value={brand.name} onChange={(e) => update((b) => ({ ...b, name: e.target.value }))} />
        </label>
        <p className="text-xs text-slate-500">The phone's launcher name and icon are part of the installed app. Changing those needs a new app build through the release process.</p>
        <button type="button" disabled={busy} onClick={() => void restore('name')} className="min-h-[44px] rounded-xl bg-silver-100 px-3 text-sm font-bold">Restore default name</button>
      </section>

      <section className={box} aria-label="Logo">
        <h3 className="font-bold">Logo</h3>
        <div className="flex items-center gap-3">
          <img src={logoSrc(brand)} alt="Current logo" className="h-16 w-16 rounded-xl border border-silver-200 object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO; }} />
          <p className="text-sm text-slate-600">{brand.logo ? 'A custom logo is in your draft.' : 'The original Authaly logo.'}</p>
        </div>
        <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-silver-100 font-bold">
          <ImagePlus className="h-4 w-4" /> Choose a picture
          <input ref={fileRef} type="file" aria-label="Logo file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        <p className="text-xs text-slate-500">PNG, JPG or WebP. Up to 1 MB. Between 64 and 4096 pixels, close to square. A transparent PNG looks best.</p>
        {pending && (
          <div className="flex items-center gap-3 rounded-xl border border-silver-200 p-3">
            <img src={pending.url} alt="New logo preview" className="h-16 w-16 object-contain" />
            <span className="min-w-0 flex-1 truncate text-sm">{pending.file.name}</span>
            <button type="button" disabled={busy} onClick={() => { setPending(null); if (fileRef.current) fileRef.current.value = ''; }} className="min-h-[44px] rounded-xl bg-silver-100 px-3 text-sm font-bold">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void uploadLogo()} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0055FF] px-3 text-sm font-bold text-white"><Upload className="h-4 w-4" /> Use this logo</button>
          </div>
        )}
        <button type="button" disabled={busy} onClick={() => void restore('logo')} className="min-h-[44px] rounded-xl bg-silver-100 px-3 text-sm font-bold">Restore default logo</button>
        <p className="text-xs text-slate-500">Your previous logo is kept. Going back to an earlier version in the Appearance history brings it back.</p>
      </section>

      <section className={box} aria-label="Footer">
        <h3 className="font-bold">Footer</h3>
        <label className="block text-sm font-semibold">Powered-by text
          <input className={field} maxLength={40} value={f.poweredBy} onChange={(e) => setFooter({ poweredBy: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold">Company
          <input className={field} maxLength={80} value={f.company} onChange={(e) => setFooter({ company: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold">Notice (after the company; may be empty)
          <input className={field} maxLength={120} value={f.notice} onChange={(e) => setFooter({ notice: e.target.value })} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Year
            <select className={field} value={f.yearMode} onChange={(e) => setFooter({ yearMode: e.target.value === 'auto' ? 'auto' : 'fixed' })}>
              <option value="fixed">A fixed year</option><option value="auto">Always the current year</option>
            </select>
          </label>
          {f.yearMode === 'fixed' && (
            <label className="block text-sm font-semibold">Fixed year
              <input className={field} type="number" min={2000} max={2100} value={f.year} onChange={(e) => setFooter({ year: Math.trunc(Number(e.target.value)) })} />
            </label>
          )}
        </div>
        <p className="text-sm font-semibold">Show the footer on</p>
        <div className="grid gap-1 sm:grid-cols-2">
          {PLACES.map(([id, label]) => (
            <label key={id} className="flex min-h-[44px] items-center gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={f.show[id]} onChange={(e) => setFooter({ show: { ...f.show, [id]: e.target.checked } })} /> {label}
            </label>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void restore('footer')} className="min-h-[44px] rounded-xl bg-silver-100 px-3 text-sm font-bold">Restore default footer</button>
      </section>

      <section className={box} aria-label="Save and publish">
        <label className="block text-sm font-semibold">Note for this version (optional)
          <input className={field} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: New logo" />
        </label>
        <div className="grid gap-2 sm:grid-cols-4">
          <button type="button" disabled={busy || !dirty} onClick={() => void saveDraft()} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-silver-100 font-bold disabled:opacity-50"><Save className="h-4 w-4" /> Save draft</button>
          <button type="button" disabled={busy || Boolean(problem)} onClick={() => void publish()} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0055FF] font-bold text-white disabled:opacity-50"><Send className="h-4 w-4" /> Publish</button>
          <button type="button" disabled={busy} onClick={() => void load()} className="min-h-[48px] rounded-xl bg-silver-100 font-bold">Discard changes</button>
          <button type="button" disabled={busy} onClick={() => void restore('all')} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-silver-100 font-bold"><RotateCcw className="h-4 w-4" /> Restore all</button>
        </div>
      </section>
    </div>
  );
};

export default OwnerBranding;
