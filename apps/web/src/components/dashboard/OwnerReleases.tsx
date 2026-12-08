import { confirmDialog, promptDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useState } from 'react';
import { CloudDownload, Rocket, Undo2 } from 'lucide-react';
import {
  githubDraft, ownerPolicySave, ownerReleaseList, ownerReleasePublish, ownerReleaseSave, ownerReleaseStats, ownerReleaseTest, ownerReleaseWithdraw,
  type OwnerReleaseData, type ReleaseStats,
} from '../../services/releaseService';

const box = 'space-y-3 rounded-2xl border border-silver-200 bg-white p-4';
const field = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
type Msg = { ok: boolean; text: string } | null;

export const OwnerReleases: React.FC = () => {
  const [data, setData] = useState<OwnerReleaseData | null>(null);
  const [stats, setStats] = useState<ReleaseStats | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [f, setF] = useState({ id: null as string | null, name: '', code: '', notes: '', min: '24', url: '', sha: '', size: '', mandatory: false });
  const [pol, setPol] = useState({ enabled: true, onStart: true, hours: '12', message: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await ownerReleaseList();
      setData(d);
      setPol({ enabled: d.policy.updates_enabled, onStart: d.policy.check_on_start, hours: String(d.policy.check_interval_hours), message: d.policy.banner_message });
      setStats(await ownerReleaseStats());
    } catch (e) { setMsg({ ok: false, text: say(e) }); setData({ releases: [], policy: { updates_enabled: true, check_on_start: true, check_interval_hours: 12, banner_message: '' } }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (task: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await task() }); await load(); } catch (e) { setMsg({ ok: false, text: say(e) }); } finally { setBusy(false); }
  };
  const fromGithub = () => act(async () => {
    const g = await githubDraft();
    setF((x) => ({ ...x, name: g.name, code: String(g.code), url: g.url, sha: g.sha256, size: String(g.size) }));
    return `Filled from GitHub release ${g.name}. Add the notes, then save the draft.`;
  });
  const save = () => act(async () => {
    const id = await ownerReleaseSave({ id: f.id, name: f.name, code: Number(f.code), notes: f.notes, minAndroid: Number(f.min), url: f.url, sha256: f.sha, size: f.size ? Number(f.size) : null, mandatory: f.mandatory });
    setF({ id: null, name: '', code: '', notes: '', min: '24', url: '', sha: '', size: '', mandatory: false });
    return `Draft saved (${id.slice(0, 8)}). Test it, then publish.`;
  });

  if (!data) return <div className="authaly-skeleton h-64 rounded-2xl" role="status" aria-label="Loading releases" />;
  const live = data.releases.find((r) => r.status === 'published');
  return (
    <div className="space-y-4">
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      <section className={box} aria-label="Release status">
        <h3 className="font-bold">Live release</h3>
        {live ? <p className="text-sm">Version <b>{live.versionName}</b> (code {live.versionCode}) is live on the download page since {live.publishedAt ? new Date(live.publishedAt).toLocaleString() : ''}.</p>
          : <p className="text-sm text-slate-600">Nothing is published here. The download page falls back to the newest GitHub release.</p>}
        {stats && <p className="text-xs text-slate-500">Last 7 days: {Object.keys(stats.last7days).length === 0 ? 'no activity yet' : Object.entries(stats.last7days).map(([k, n]) => `${k.replace('_', ' ')} ${n}`).join(' · ')}</p>}
      </section>

      <section className={box} aria-label="New release">
        <h3 className="font-bold">{f.id ? 'Edit draft' : 'New release'}</h3>
        <button type="button" disabled={busy} onClick={() => void fromGithub()} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-bold"><CloudDownload className="h-4 w-4" /> Fill from the newest GitHub release</button>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Version name<input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="3.1.2" /></label>
          <label className="text-sm font-semibold">Version code (must keep growing)<input className={field} inputMode="numeric" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="30102" /></label>
          <label className="text-sm font-semibold">Lowest Android API level<input className={field} inputMode="numeric" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
          <label className="text-sm font-semibold">File size in bytes<input className={field} inputMode="numeric" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></label>
        </div>
        <label className="block text-sm font-semibold">Download link (https, ends in .apk)<input className={field} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
        <label className="block text-sm font-semibold">SHA-256 checksum (64 letters and numbers)<input className={`${field} font-mono`} value={f.sha} onChange={(e) => setF({ ...f, sha: e.target.value })} /></label>
        <label className="block text-sm font-semibold">What is new<textarea className={field} rows={3} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.mandatory} onChange={(e) => setF({ ...f, mandatory: e.target.checked })} /> Ask everyone to update (the notice cannot be hidden)</label>
        <button type="button" disabled={busy} onClick={() => void save()} className="min-h-[46px] rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white disabled:opacity-50">Save draft</button>
      </section>

      <section className={box} aria-label="All releases">
        <h3 className="font-bold">All releases</h3>
        {data.releases.length === 0 && <p className="text-sm text-slate-500">No releases saved yet.</p>}
        {data.releases.map((r) => (
          <div key={r.id} className="space-y-2 border-t border-silver-200 pt-3 text-sm">
            <p><b>{r.versionName}</b> · code {r.versionCode} · <b className={r.status === 'published' ? 'text-emerald-700' : r.status === 'withdrawn' ? 'text-red-700' : 'text-slate-600'}>{r.status}</b>{r.mandatory ? ' · mandatory' : ''}{r.withdrawReason ? ` · ${r.withdrawReason}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void act(async () => { const t = await ownerReleaseTest(r.id); return t.ok ? 'Test passed. This release is ready to publish.' : `Not ready: ${t.problems.join('; ')}`; })} className="min-h-[44px] rounded-xl bg-slate-100 px-4 font-bold">Test</button>
              {r.status === 'draft' && <button type="button" disabled={busy} onClick={() => setF({ id: r.id, name: r.versionName, code: String(r.versionCode), notes: r.notes, min: String(r.minAndroid), url: r.downloadUrl ?? '', sha: r.sha256 ?? '', size: r.sizeBytes ? String(r.sizeBytes) : '', mandatory: r.mandatory })} className="min-h-[44px] rounded-xl bg-slate-100 px-4 font-bold">Edit</button>}
              {r.status !== 'published' && <button type="button" disabled={busy} onClick={() => { void confirmDialog({ title: `Publish ${r.versionName}?`, message: 'The download page and the apps will show it at once.', confirmLabel: 'Publish' }).then((ok) => { if (ok) void act(async () => { await ownerReleasePublish(r.id); return `${r.versionName} is live.`; }); }); }} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 font-bold text-white"><Rocket className="h-4 w-4" /> Publish</button>}
              {r.status === 'published' && <button type="button" disabled={busy} onClick={() => { void promptDialog({ title: 'Withdraw this release?', message: 'Why are you withdrawing it? Phones that already installed it keep it.', placeholder: 'Reason', maxLength: 200, confirmLabel: 'Withdraw' }).then((why) => { if (why !== null) void act(async () => { await ownerReleaseWithdraw(r.id, why); return `${r.versionName} withdrawn. Phones that already installed it keep it.`; }); }); }} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-red-50 px-4 font-bold text-red-700"><Undo2 className="h-4 w-4" /> Withdraw</button>}
            </div>
          </div>
        ))}
      </section>

      <section className={box} aria-label="Update settings">
        <h3 className="font-bold">Update settings</h3>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pol.enabled} onChange={(e) => setPol({ ...pol, enabled: e.target.checked })} /> Tell apps when a new version exists</label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pol.onStart} onChange={(e) => setPol({ ...pol, onStart: e.target.checked })} /> Check each time the app opens</label>
        <label className="block text-sm font-semibold">Check again after (hours)<input className={field} inputMode="numeric" value={pol.hours} onChange={(e) => setPol({ ...pol, hours: e.target.value })} /></label>
        <button type="button" disabled={busy} onClick={() => void act(async () => { await ownerPolicySave({ enabled: pol.enabled, onStart: pol.onStart, hours: Number(pol.hours), message: pol.message }); return 'Update settings saved.'; })} className="min-h-[46px] rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white">Save settings</button>
      </section>

      {stats && (stats.recentErrors.length > 0 || stats.audit.length > 0) && (
        <section className={box} aria-label="Release activity">
          {stats.recentErrors.length > 0 && <><h3 className="font-bold">Recent problems</h3>{stats.recentErrors.map((e) => <p key={e.at + e.kind} className="border-t border-silver-200 py-1 text-xs text-slate-600">{e.kind.replace('_', ' ')} · {e.source} {e.appVersion ?? ''} · {e.detail ?? ''} · {new Date(e.at).toLocaleString()}</p>)}</>}
          {stats.audit.length > 0 && <><h3 className="font-bold">Who changed what</h3>{stats.audit.map((a) => <p key={a.at + a.action} className="border-t border-silver-200 py-1 text-xs text-slate-600">{a.action} · {a.by ?? ''} · {new Date(a.at).toLocaleString()}</p>)}</>}
        </section>
      )}
    </div>
  );
};
export default OwnerReleases;
