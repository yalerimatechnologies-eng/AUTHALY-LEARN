import React, { useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { naira, plansAndStatus, type Audience, type PlanStatus } from '../services/billingService';

const LABEL: Record<string, { text: string; cls: string }> = {
  active: { text: 'Paid', cls: 'bg-emerald-50 text-emerald-700' },
  rejected: { text: 'Not accepted', cls: 'bg-red-50 text-red-700' },
};

// Payment history for the student profile. Unpaid or abandoned attempts are not shown here, only payments that were received (or refused).
export const BillingHistory: React.FC<{ audience: Audience; refreshKey?: number }> = ({ audience, refreshKey = 0 }) => {
  const [rows, setRows] = useState<PlanStatus['history'] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    plansAndStatus(audience).then(
      (d) => { if (alive) { setRows(d.history); setError(''); } },
      (e: Error) => { if (alive) setError(e.message); },
    );
    return () => { alive = false; };
  }, [audience, refreshKey]);

  const shown = (rows ?? []).filter((h) => h.status === 'active' || h.status === 'rejected');

  return (
    <section className="authaly-glass space-y-3 p-5" aria-label="Billing">
      <h2 className="flex items-center gap-2 font-bold"><Receipt className="h-5 w-5 text-[#0055FF]" /> Billing</h2>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!error && rows === null && <p className="text-sm text-slate-600">Checking…</p>}
      {!error && rows !== null && shown.length === 0 && <p className="text-sm text-slate-600">No payments yet.</p>}
      {shown.map((h) => {
        const tag = LABEL[h.status] ?? { text: h.status, cls: 'bg-slate-100 text-slate-600' };
        return (
          <div key={h.reference} className="space-y-1 border-t border-silver-200 pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <b>{h.name} plan</b>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tag.cls}`}>{tag.text}</span>
            </div>
            <p className="text-slate-700">{naira(h.amount)} · {new Date(h.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</p>
            {h.status === 'active' && h.endsAt && <p className="text-xs text-slate-500">Active until {new Date(h.endsAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
            {h.note && <p className="text-xs text-slate-500">{h.note}</p>}
            <p className="font-mono text-xs text-slate-400">Ref {h.reference}</p>
          </div>
        );
      })}
    </section>
  );
};

export default BillingHistory;
