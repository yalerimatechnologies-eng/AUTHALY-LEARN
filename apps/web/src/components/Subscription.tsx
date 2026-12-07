import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Crown, Loader2, Sparkles } from 'lucide-react';
import { cancelPending, naira, plansAndStatus, requestPlan, type Audience, type Plan, type PlanStatus } from '../services/billingService';

const input = 'authaly-input min-h-[46px] w-full rounded-xl px-3 text-base text-[#0A0D14]';

// Basic and Pro plans. A plan starts when the owner confirms the payment, never before.
export const Subscription: React.FC<{ audience: Audience }> = ({ audience }) => {
  const [data, setData] = useState<PlanStatus | null>(null);
  const [picked, setPicked] = useState<Plan | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    plansAndStatus(audience).then(setData, (e: Error) => setMsg({ ok: false, text: e.message }));
  }, [audience]);
  useEffect(() => { load(); }, [load]);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await task() });
      load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };

  if (!data) return msg ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg.text}</p> : <div role="status" aria-label="Loading plans" className="authaly-skeleton h-40 rounded-2xl" />;

  const days = data.current ? Math.max(0, Math.ceil((Date.parse(data.current.endsAt) - Date.now()) / 86400000)) : 0;

  return (
    <section className="authaly-glass space-y-4 p-5" aria-label="Subscription">
      <h3 className="flex items-center gap-2 font-bold"><Crown className="h-5 w-5 text-[#0055FF]" /> My plan</h3>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      {data.current ? (
        <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> <span><b>{data.current.name}</b> plan is active until {new Date(data.current.endsAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })} ({days} days left).</span></p>
      ) : (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600">You have no active plan.</p>
      )}

      {data.pending && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-bold"><Clock className="h-4 w-4" /> Waiting for payment confirmation</p>
          <p>Plan: <b>{data.pending.name}</b>. Amount: <b>{naira(data.pending.amount)}</b>.</p>
          <p>Your payment reference: <b className="select-all font-mono text-base">{data.pending.reference}</b></p>
          <p className="whitespace-pre-line">{data.instructions || 'Payment details have not been added yet. Ask your administrator.'}</p>
          <p className="text-xs">Your plan starts after the owner sees your payment and confirms it.</p>
          <button type="button" disabled={busy} onClick={() => void run(async () => { await cancelPending(audience); return 'Request cancelled.'; })} className="min-h-[44px] rounded-xl bg-white px-4 text-sm font-bold">Cancel this request</button>
        </div>
      )}

      {!data.pending && data.plans.length === 0 && <p className="text-sm text-slate-500">No plans are available yet.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {data.plans.map((p) => (
          <article key={p.id} className={`space-y-2 rounded-2xl border p-4 ${p.tier === 'pro' ? 'border-[#0055FF]' : 'border-silver-200'}`}>
            <h4 className="flex items-center gap-2 text-lg font-extrabold">{p.tier === 'pro' && <Sparkles className="h-5 w-5 text-[#0055FF]" />}{p.name}</h4>
            <p className="text-2xl font-black">{p.price === null ? <span className="text-sm font-semibold text-slate-500">Price not set yet</span> : <>{naira(p.price)}<span className="text-xs font-semibold text-slate-500"> / {p.days} days</span></>}</p>
            {p.features.length > 0 && <ul className="space-y-1 text-sm">{p.features.map((f) => <li key={f} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{f}</li>)}</ul>}
            <button type="button" disabled={busy || p.price === null || Boolean(data.pending)} onClick={() => { setPicked(p); setMsg(null); }} className="authaly-btn-3d min-h-[46px] w-full rounded-xl px-4 text-sm font-bold text-white disabled:opacity-40">
              {data.current?.tier === p.tier ? 'Renew' : 'Choose'} {p.name}
            </button>
          </article>
        ))}
      </div>

      {picked && !data.pending && picked.price !== null && (
        <div className="space-y-3 rounded-2xl border border-silver-200 p-4">
          <p className="text-sm">You chose <b>{picked.name}</b> for <b>{naira(picked.price)}</b>. You will get a payment reference to use when you pay.</p>
          <label className="block text-sm font-semibold">Name you will pay with (optional)
            <input className={input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: Musa Ibrahim" />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void run(async () => { const r = await requestPlan(picked.id, note); setPicked(null); setNote(''); return `Your reference is ${r.reference}. Pay ${naira(r.amount)} and use it.`; })} className="authaly-btn-3d min-h-[46px] flex-1 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-50">
              {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Get my payment reference'}
            </button>
            <button type="button" onClick={() => setPicked(null)} className="min-h-[46px] rounded-xl bg-slate-100 px-4 text-sm font-bold">Cancel</button>
          </div>
        </div>
      )}

      {data.history.length > 0 && (
        <div>
          <p className="text-sm font-bold">History</p>
          {data.history.map((h) => (
            <p key={h.reference} className="border-t border-silver-200 py-2 text-xs text-slate-600">
              <b>{h.name}</b> · {naira(h.amount)} · {h.status} · {new Date(h.at).toLocaleDateString()} · {h.reference}{h.note ? ` · ${h.note}` : ''}
            </p>
          ))}
        </div>
      )}
    </section>
  );
};

export default Subscription;
