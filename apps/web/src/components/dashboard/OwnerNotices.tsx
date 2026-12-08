import { confirmDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Megaphone, Trash2, Upload, Wrench } from 'lucide-react';
import {
  listenLive, ownerBroadcastCreate, ownerBroadcastList, ownerBroadcastWithdraw, ownerMaintenanceSave, maintenanceStatus, pingLive, uploadPostFile,
  type Audience, type OwnerPost,
} from '../../services/noticeService';

const box = 'space-y-3 rounded-2xl border border-silver-200 bg-white p-4';
const field = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const NAMES: Record<Audience, string> = { student: 'Students', teacher: 'Teachers', admin: 'Administrators' };
type Msg = { ok: boolean; text: string } | null;
const Note: React.FC<{ m: Msg }> = ({ m }) => (m ? <p role={m.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${m.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{m.text}</p> : null);

export const OwnerBroadcast: React.FC = () => {
  const [who, setWho] = useState<Record<Audience, boolean>>({ student: true, teacher: true, admin: false });
  const [kind, setKind] = useState('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [days, setDays] = useState('0');
  const [file, setFile] = useState<File | null>(null);
  const [posts, setPosts] = useState<OwnerPost[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => { ownerBroadcastList().then(setPosts, (e) => { setMsg({ ok: false, text: say(e) }); setPosts([]); }); }, []);
  useEffect(() => { load(); }, [load]);

  const chosen = (Object.keys(who) as Audience[]).filter((a) => who[a]);
  const all = chosen.length === 3;

  const send = async () => {
    if (chosen.length === 0) { setMsg({ ok: false, text: 'Choose who will see this post.' }); return; }
    if (!title.trim()) { setMsg({ ok: false, text: 'Write a title.' }); return; }
    if (!(await confirmDialog({ title: 'Send this post?', message: `Send "${title.trim()}" to ${chosen.map((a) => NAMES[a]).join(', ')} now?`, confirmLabel: 'Send now' }))) return;
    setBusy(true); setMsg(null);
    try {
      const up = file ? await uploadPostFile(file) : null;
      const expires = Number(days) > 0 ? new Date(Date.now() + Number(days) * 86400000).toISOString() : null;
      await ownerBroadcastCreate({ title, body, kind: up ? (up.type.startsWith('image/') ? 'image' : 'file') : kind, audiences: chosen, file: up, expires });
      pingLive('broadcast');
      setTitle(''); setBody(''); setFile(null); if (pick.current) pick.current.value = '';
      setMsg({ ok: true, text: 'Posted. People who have the app open see it now. Others see it the next time they open it.' });
      load();
    } catch (e) { setMsg({ ok: false, text: say(e) }); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Note m={msg} />
      <section className={box} aria-label="New post">
        <h3 className="flex items-center gap-2 font-bold"><Megaphone className="h-5 w-5 text-[#0055FF]" /> New post</h3>
        <fieldset>
          <legend className="text-sm font-semibold">Who will see it?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            <label className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-sm font-bold ${all ? 'border-[#0055FF] bg-blue-50' : 'border-silver-300'}`}>
              <input type="checkbox" checked={all} onChange={(e) => setWho({ student: e.target.checked, teacher: e.target.checked, admin: e.target.checked })} /> Everyone
            </label>
            {(Object.keys(NAMES) as Audience[]).map((a) => (
              <label key={a} className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${who[a] ? 'border-[#0055FF] bg-blue-50' : 'border-silver-300'}`}>
                <input type="checkbox" checked={who[a]} onChange={(e) => setWho({ ...who, [a]: e.target.checked })} /> {NAMES[a]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Type
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}><option value="announcement">Announcement</option><option value="update">Update</option><option value="notice">Notice</option></select>
          </label>
          <label className="text-sm font-semibold">Show it for
            <select className={field} value={days} onChange={(e) => setDays(e.target.value)}><option value="0">Until I withdraw it</option><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select>
          </label>
        </div>
        <label className="block text-sm font-semibold">Title<input className={field} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="block text-sm font-semibold">Message<textarea className={field} rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <div>
          <input ref={pick} type="file" aria-label="Attach a picture or PDF" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => pick.current?.click()} className="flex min-h-[46px] items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-bold"><Upload className="h-4 w-4" /> {file ? file.name : 'Attach a picture or PDF (up to 10 MB)'}</button>
        </div>
        <button type="button" disabled={busy} onClick={() => void send()} className="min-h-[48px] w-full rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send now'}</button>
      </section>

      <section className={box} aria-label="Posts">
        <h3 className="font-bold">Your posts</h3>
        {posts === null && <div className="authaly-skeleton h-16 rounded-xl" role="status" aria-label="Loading posts" />}
        {posts?.length === 0 && <p className="text-sm text-slate-500">Nothing posted yet.</p>}
        {posts?.map((p) => (
          <div key={p.id} className="flex items-start gap-3 border-t border-silver-200 pt-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-bold">{p.title} <span className={`text-xs ${p.status === 'live' ? 'text-emerald-700' : 'text-slate-500'}`}>{p.status === 'live' ? 'live' : 'withdrawn'}</span></p>
              <p className="text-xs text-slate-500">To {p.audiences.map((a) => NAMES[a]).join(', ')} · {new Date(p.at).toLocaleString()}{p.fileName ? ` · ${p.fileName}` : ''}</p>
            </div>
            {p.status === 'live' && <button type="button" aria-label={`Withdraw ${p.title}`} onClick={() => { void confirmDialog({ title: 'Withdraw this post?', message: 'People will stop seeing it.', confirmLabel: 'Withdraw', tone: 'danger' }).then((ok) => { if (ok) void ownerBroadcastWithdraw(p.id).then(() => { pingLive('broadcast'); load(); }, (e) => setMsg({ ok: false, text: say(e) })); }); }} className="flex min-h-[44px] items-center gap-1 rounded-xl bg-red-50 px-3 font-bold text-red-700"><Trash2 className="h-4 w-4" /> Withdraw</button>}
          </div>
        ))}
      </section>
    </div>
  );
};

export const OwnerMaintenance: React.FC = () => {
  const [on, setOn] = useState(false);
  const [title, setTitle] = useState('We are in maintenance');
  const [reason, setReason] = useState('');
  const [back, setBack] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void maintenanceStatus().then((m) => { if (m) { setOn(m.on); setTitle(m.title); setReason(m.reason); setBack(m.backAt); } setReady(true); });
    return listenLive(() => undefined);
  }, []);

  const save = async () => {
    if (on && !(await confirmDialog({ title: 'Turn maintenance ON?', message: 'Students, teachers and administrators will be shown the maintenance page until you turn it off. You can still use this owner page.', confirmLabel: 'Turn ON', tone: 'danger' }))) return;
    setBusy(true); setMsg(null);
    try {
      await ownerMaintenanceSave({ on, title, reason, backAt: back });
      pingLive('maintenance');
      setMsg({ ok: true, text: on ? 'Maintenance is ON. People are being shown the maintenance page now.' : 'Maintenance is OFF. Everyone can use Authaly again.' });
    } catch (e) { setMsg({ ok: false, text: say(e) }); } finally { setBusy(false); }
  };
  if (!ready) return <div className="authaly-skeleton h-48 rounded-2xl" role="status" aria-label="Loading maintenance" />;

  return (
    <div className="space-y-4">
      <Note m={msg} />
      <section className={box} aria-label="Maintenance mode">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-bold"><Wrench className="h-5 w-5 text-[#0055FF]" /> Maintenance mode</h3>
          <button type="button" role="switch" aria-checked={on} aria-label="Maintenance switch" onClick={() => setOn(!on)} className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${on ? 'bg-amber-500' : 'bg-slate-300'}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-7' : 'left-1'}`} />
          </button>
        </div>
        <p className="text-xs text-slate-500">When ON, students, teachers and administrators see a maintenance page instead of the app. Sign-in pages show it too. This owner page and the download page stay open. It blocks the app screens. It does not lock the database.</p>
        <label className="block text-sm font-semibold">Page title<input className={field} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="block text-sm font-semibold">Reason people will see<textarea className={field} rows={4} maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Example: We are upgrading our servers to make classes faster." /></label>
        <label className="block text-sm font-semibold">Expected back (optional)<input className={field} maxLength={80} value={back} onChange={(e) => setBack(e.target.value)} placeholder="Example: Today at 6:00 PM" /></label>
        <button type="button" disabled={busy} onClick={() => void save()} className="min-h-[48px] w-full rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save maintenance setting'}</button>
      </section>
    </div>
  );
};
