import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Crown, Loader2, Lock, Rocket, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { cancelPending, naira, paymentStart, plansAndStatus, requestPlan, type Audience, type Plan, type PlanStatus } from '../services/billingService';
import { openPaystack } from '../services/paystack';

const input = 'authaly-input min-h-[46px] w-full rounded-xl px-3 text-base text-[#0A0D14]';
const TIER_ICON = { free: Star, basic: Sparkles, pro: Rocket, max: Crown } as const;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Free, Basic, Pro and Max. With online payment the plan starts only after Paystack confirms it to our server.
export const Subscription: React.FC<{ audience: Audience; showHistory?: boolean; onChanged?: () => void }> = ({ audience, showHistory = true, onChanged }) => {
  const [data, setData] = useState<PlanStatus | null>(null);
  const [picked, setPicked] = useState<Plan | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const alive = useRef(true);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => () => { alive.current = false; }, []);

  const load = useCallback(() => plansAndStatus(audience).then((d) => { if (alive.current) setData(d); return d; }, (e: Error) => { if (alive.current) setMsg({ ok: false, text: e.message }); return null; }), [audience]);
  useEffect(() => { void load(); }, [load]);

  const run = async (task: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await task() }); await load(); changed.current?.(); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' }); }
    finally { setBusy(false); }
  };

  const payOnline = (p: Plan) => run(async () => {
    const s = await paymentStart(p.id);
    const result = await openPaystack({ key: s.publicKey, email: s.email, amountKobo: s.amountKobo, reference: s.reference });
    if (result === 'closed') return 'Payment window closed. No money was taken unless you finished paying.';
    setWaiting(true);
    // The plan appears only when the server has confirmed the payment with Paystack. We just wait and look.
    for (let i = 0; i < 20; i += 1) {
      await sleep(3000);
      const d = await load();
      if (d?.current?.tier === p.tier && !d.pending) { setWaiting(false); return `Payment received. Your ${p.name} plan is active.`; }
    }
    setWaiting(false);
    return 'We are still confirming your payment. This can take a few minutes. Your plan starts by itself, and you can refresh this page.';
  });

  if (!data) return msg ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{msg.text}</p> : <div role="status" aria-label="Loading plans" className="authaly-skeleton h-40 rounded-2xl" />;

  const days = data.current ? Math.max(0, Math.ceil((Date.parse(data.current.endsAt) - Date.now()) / 86400000)) : 0;
  const online = Boolean(data.online && data.publicKey);
  const onFree = !data.current;

  return (
    <section className="authaly-glass space-y-4 p-5" aria-label="Subscription">
      <h3 className="flex items-center gap-2 font-bold"><Crown className="h-5 w-5 text-[#0055FF]" /> My plan</h3>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {waiting && <p role="status" className="flex items-center gap-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-800"><Loader2 className="h-4 w-4 animate-spin" /> Confirming your payment with the bank. Please wait…</p>}

      {data.current ? (
        <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> <span><b>{data.current.name}</b> plan is active until {new Date(data.current.endsAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })} ({days} days left).</span></p>
      ) : (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600">You are on the Free plan. Upgrade any time.</p>
      )}

      {data.pending && data.pending.provider !== 'paystack' && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-bold"><Clock className="h-4 w-4" /> Waiting for payment confirmation</p>
          <p>Plan: <b>{data.pending.name}</b>. Amount: <b>{naira(data.pending.amount)}</b>.</p>
          <p>Your payment reference: <b className="select-all font-mono text-base">{data.pending.reference}</b></p>
          <p className="whitespace-pre-line">{data.instructions || 'Payment details have not been added yet. Ask your administrator.'}</p>
          <p className="text-xs">Your plan starts after the owner sees your payment and confirms it.</p>
          <button type="button" disabled={busy} onClick={() => void run(async () => { await cancelPending(audience); return 'Request cancelled.'; })} className="min-h-[44px] rounded-xl bg-white px-4 text-sm font-bold">Cancel this request</button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {data.plans.map((p) => {
          const Icon = TIER_ICON[p.tier];
          const free = p.tier === 'free';
          const isNow = free ? onFree : data.current?.tier === p.tier;
          const manualPending = Boolean(data.pending && data.pending.provider !== 'paystack');
          return (
            <article key={p.id} className={`relative space-y-2 rounded-2xl border p-4 ${p.tier === 'pro' ? 'border-[#0055FF] shadow-[0_0_0_1px_#0055FF]' : 'border-silver-200'}`}>
              {p.tier === 'pro' && <span className="absolute -top-2.5 right-3 rounded-full bg-[#0055FF] px-2 py-0.5 text-[10px] font-bold text-white">MOST POPULAR</span>}
              <h4 className="flex items-center gap-2 text-lg font-extrabold"><Icon className="h-5 w-5 text-[#0055FF]" />{p.name}</h4>
              <p className="text-2xl font-black">
                {free ? 'Free' : p.price === null ? <span className="text-sm font-semibold text-slate-500">Price not set yet</span> : <>{naira(p.price)}<span className="text-xs font-semibold text-slate-500"> / {p.days} days</span></>}
              </p>
              {p.features.length > 0 && <ul className="space-y-1 text-sm">{p.features.map((f) => <li key={f} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{f}</li>)}</ul>}
              {free ? (
                <p className="rounded-xl bg-slate-100 py-2.5 text-center text-sm font-bold text-slate-600">{isNow ? 'Your plan now' : 'Included for everyone'}</p>
              ) : (
                <button type="button" disabled={busy || waiting || p.price === null || manualPending}
                  onClick={() => { if (online) void payOnline(p); else { setPicked(p); setMsg(null); } }}
                  className="authaly-btn-3d flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-40">
                  {busy && picked === null && online ? <Loader2 className="h-5 w-5 animate-spin" /> : online ? <><Lock className="h-4 w-4" /> {isNow ? 'Renew' : 'Pay'} {p.price !== null ? naira(p.price) : ''}</> : <>{isNow ? 'Renew' : 'Choose'} {p.name}</>}
                </button>
              )}
            </article>
          );
        })}
      </div>
      {online && <p className="flex items-center justify-center gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Secure card, bank and transfer payment by Paystack. Authaly never sees your card.</p>}

      {!online && picked && !data.pending && picked.price !== null && (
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

      {showHistory && data.history.length > 0 && (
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
