import { confirmDialog, promptDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  adminSubscriptions, adminTeacherApplications, naira, ownerInstructionsSave, ownerOnlineSave, ownerPlanSave, ownerPlansGet, subscriptionDecide, teacherDecide,
  type ApplicationRow, type OwnerPlan, type PaymentRow,
} from '../../services/billingService';

const box = 'space-y-3 rounded-2xl border border-silver-200 bg-white p-4';
const field = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';
const say = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

const Notice: React.FC<{ m: { ok: boolean; text: string } | null }> = ({ m }) =>
  m ? <p role={m.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${m.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{m.text}</p> : null;

function PlanEditor({ plan, onSaved }: { plan: OwnerPlan; onSaved: (m: { ok: boolean; text: string }) => void }) {
  const [name, setName] = useState(plan.name);
  const [price, setPrice] = useState(plan.price === null ? '' : String(plan.price));
  const [days, setDays] = useState(String(plan.days));
  const [features, setFeatures] = useState(plan.features.join('\n'));
  const [active, setActive] = useState(plan.active);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const n = price.trim() === '' ? null : Number(price);
      if (n !== null && (!Number.isInteger(n) || n < 0)) throw new Error('The price must be a whole number of naira, or empty.');
      const d = Number(days);
      if (!Number.isInteger(d) || d < 1 || d > 366) throw new Error('Days must be between 1 and 366.');
      await ownerPlanSave({ id: plan.id, name, price: n, days: d, features: features.split('\n').map((f) => f.trim()).filter(Boolean), active });
      onSaved({ ok: true, text: `${plan.audience === 'client' ? 'Student' : 'Teacher'} ${name} plan saved.` });
    } catch (e) {
      onSaved({ ok: false, text: say(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={box}>
      <h4 className="font-bold">{plan.audience === 'client' ? 'Student' : 'Teacher'} · {plan.tier === 'pro' ? 'Pro' : 'Basic'}</h4>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-sm font-semibold">Name<input className={field} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block text-sm font-semibold">Price in naira<input className={field} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} placeholder="Empty = not for sale" /></label>
        <label className="block text-sm font-semibold">Days it lasts<input className={field} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} /></label>
      </div>
      <label className="block text-sm font-semibold">Benefits (one on each line, at most 8)
        <textarea className={field} rows={3} value={features} onChange={(e) => setFeatures(e.target.value)} />
      </label>
      <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} /> Shown to users</label>
      <button type="button" disabled={busy} onClick={() => void save()} className="min-h-[46px] rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white disabled:opacity-50">Save this plan</button>
    </div>
  );
}

export const OwnerPayments: React.FC = () => {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [filter, setFilter] = useState('pending');
  const [plans, setPlans] = useState<OwnerPlan[]>([]);
  const [instr, setInstr] = useState('');
  const [online, setOnline] = useState(false);
  const [pubKey, setPubKey] = useState('');
  const [recent, setRecent] = useState<Array<{ reference: string; outcome: string; at: string }>>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (f: string) => {
    try {
      setRows(await adminSubscriptions(f));
    } catch (e) { setMsg({ ok: false, text: say(e) }); setRows([]); }
  }, []);
  useEffect(() => { void load(filter); }, [filter, load]);
  useEffect(() => {
    ownerPlansGet().then((r) => { setPlans(r.plans); setInstr(r.instructions); setOnline(r.online); setPubKey(r.publicKey); setRecent(r.recent); }, (e) => setMsg({ ok: false, text: say(e) }));
  }, []);

  const decide = async (r: PaymentRow, approve: boolean) => {
    let note = '';
    if (approve) {
      if (!(await confirmDialog({ title: 'Confirm this payment?', message: `Confirm that you received ${naira(r.amount)} from ${r.email} with reference ${r.reference}? Their plan starts now.`, confirmLabel: 'Yes, I received it' }))) return;
    } else {
      const why = await promptDialog({ title: 'Reject this payment', message: 'Why was this payment not accepted? The user can see this note. You may leave it empty.', placeholder: 'Optional note', maxLength: 200, confirmLabel: 'Reject payment' });
      if (why === null) return;
      note = why;
    }
    try {
      await subscriptionDecide(r.id, approve, note);
      setMsg({ ok: true, text: approve ? 'Payment confirmed. The plan is active.' : 'Payment rejected.' });
      await load(filter);
    } catch (e) { setMsg({ ok: false, text: say(e) }); }
  };

  return (
    <div className="space-y-4">
      <Notice m={msg} />
      <section className={box} aria-label="Payments">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">Payments</h3>
          <select aria-label="Filter payments" className="rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="pending">Waiting</option><option value="active">Active</option><option value="rejected">Rejected</option><option value="all">All</option>
          </select>
        </div>
        {rows === null && <div className="authaly-skeleton h-20 rounded-xl" role="status" aria-label="Loading payments" />}
        {rows?.length === 0 && <p className="text-sm text-slate-500">Nothing here.</p>}
        {rows?.map((r) => (
          <div key={r.id} className="space-y-1 border-t border-silver-200 pt-3 text-sm">
            <p><b>{r.email}</b> · {r.audience === 'client' ? 'Student' : 'Teacher'} · {r.plan} · <b>{naira(r.amount)}</b></p>
            <p className="text-xs text-slate-500">Reference <b className="font-mono">{r.reference}</b> · {new Date(r.at).toLocaleString()} · {r.status}{r.payerNote ? ` · paid as "${r.payerNote}"` : ''}{r.endsAt ? ` · until ${new Date(r.endsAt).toLocaleDateString()}` : ''}</p>
            {r.status === 'pending' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => void decide(r, true)} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white"><Check className="h-4 w-4" /> I received it</button>
                <button type="button" onClick={() => void decide(r, false)} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-red-50 px-4 text-sm font-bold text-red-700"><X className="h-4 w-4" /> Reject</button>
              </div>
            )}
          </div>
        ))}
      </section>

      <section className={box} aria-label="Online payment">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-bold">Online payment (Paystack)</h3>
          <button type="button" role="switch" aria-checked={online} aria-label="Online payment switch" onClick={() => setOnline(!online)}
            className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${online ? 'bg-emerald-500' : 'bg-slate-300'}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${online ? 'left-7' : 'left-1'}`} />
          </button>
        </div>
        <p className="text-xs text-slate-500">Switch this on only after the webhook is set up and tested. While it is off, people pay by bank transfer and you confirm each payment by hand. The secret key is never put here. It lives only inside Supabase.</p>
        <label className="block text-sm font-semibold">Public key
          <input className={field} value={pubKey} onChange={(e) => setPubKey(e.target.value)} placeholder="pk_live_..." autoComplete="off" />
        </label>
        <button type="button" onClick={() => void ownerOnlineSave(online, pubKey).then(() => setMsg({ ok: true, text: online ? 'Online payment is ON.' : 'Online payment is OFF.' }), (e) => setMsg({ ok: false, text: say(e) }))} className="min-h-[46px] rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white">Save payment switch</button>
        {recent.length > 0 && (
          <div className="text-xs text-slate-600">
            <p className="font-bold">Latest messages from Paystack</p>
            {recent.map((r) => <p key={r.reference + r.at} className="border-t border-silver-200 py-1">{r.reference} · <b>{r.outcome}</b> · {new Date(r.at).toLocaleString()}</p>)}
          </div>
        )}
      </section>

      <section className={box} aria-label="Payment details">
        <h3 className="font-bold">How people pay</h3>
        <p className="text-xs text-slate-500">Shown to a student or teacher after they choose a plan. Write your bank name, account number and account name, and ask them to use their reference.</p>
        <textarea aria-label="Payment instructions" className={field} rows={4} maxLength={800} value={instr} onChange={(e) => setInstr(e.target.value)} />
        <button type="button" onClick={() => void ownerInstructionsSave(instr).then(() => setMsg({ ok: true, text: 'Payment instructions saved.' }), (e) => setMsg({ ok: false, text: say(e) }))} className="min-h-[46px] rounded-xl bg-[#0055FF] px-5 text-sm font-bold text-white">Save instructions</button>
      </section>

      <h3 className="font-bold">Plans and prices</h3>
      {plans.map((p) => <PlanEditor key={p.id} plan={p} onSaved={(m) => { setMsg(m); }} />)}
    </div>
  );
};

export const OwnerTeachers: React.FC = () => {
  const [rows, setRows] = useState<ApplicationRow[] | null>(null);
  const [filter, setFilter] = useState('pending');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async (f: string) => {
    try { setRows(await adminTeacherApplications(f)); } catch (e) { setMsg({ ok: false, text: say(e) }); setRows([]); }
  }, []);
  useEffect(() => { void load(filter); }, [filter, load]);
  const decide = async (r: ApplicationRow, approve: boolean) => {
    if (!(await confirmDialog({ title: approve ? 'Approve this teacher?' : 'Reject this application?', message: `${approve ? 'Approve' : 'Reject'} ${r.fullName} as a teacher?`, confirmLabel: approve ? 'Approve' : 'Reject', tone: approve ? 'normal' : 'danger' }))) return;
    try { await teacherDecide(r.userId, approve); setMsg({ ok: true, text: approve ? 'Teacher approved.' : 'Application rejected.' }); await load(filter); } catch (e) { setMsg({ ok: false, text: say(e) }); }
  };
  return (
    <div className="space-y-4">
      <Notice m={msg} />
      <section className={box} aria-label="Teacher applications">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">Teacher applications</h3>
          <select aria-label="Filter applications" className="rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="pending">Waiting</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All</option>
          </select>
        </div>
        {rows === null && <div className="authaly-skeleton h-20 rounded-xl" role="status" aria-label="Loading applications" />}
        {rows?.length === 0 && <p className="text-sm text-slate-500">Nothing here.</p>}
        {rows?.map((r) => (
          <div key={r.userId} className="space-y-1 border-t border-silver-200 pt-3 text-sm">
            <p><b>{r.fullName}</b> · {r.subject} · {r.phone}</p>
            <p className="text-xs text-slate-500">{r.email} · {new Date(r.at).toLocaleString()} · {r.status}</p>
            {r.bio && <p className="text-xs">{r.bio}</p>}
            {r.status === 'pending' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => void decide(r, true)} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white"><Check className="h-4 w-4" /> Approve</button>
                <button type="button" onClick={() => void decide(r, false)} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-red-50 px-4 text-sm font-bold text-red-700"><X className="h-4 w-4" /> Reject</button>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
};
