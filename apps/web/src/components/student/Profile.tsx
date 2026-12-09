import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronRight, LogOut, ShieldCheck, User } from 'lucide-react';
import { Subscription } from '../Subscription';
import { BillingHistory } from '../BillingHistory';
import { errorText, updateName } from '../../services/studentService';
import { disableFactor, enabledFactorId, startEnrolment, verifyCode } from '../../services/securityService';
import { BrandFooter } from '../Brand';
import { AvatarPicker } from '../Avatar';
import { ChatStylePanel } from '../ChatStylePanel';
import { GlassSetting } from '../GlassToggle';

const input = 'authaly-input min-h-[48px] w-full rounded-xl px-3 text-base text-[#0A0D14]';
const primary = 'authaly-btn-3d min-h-[46px] rounded-xl px-5 text-sm font-bold text-white disabled:opacity-50';

export const Profile: React.FC<{ userId: string; name: string; email: string; onName: (n: string) => void; onSignOut: () => void; onQuran: () => void }> = ({
  userId, name, email, onName, onSignOut, onQuran,
}) => {
  const [draft, setDraft] = useState(name);
  const [saved, setSaved] = useState('');
  const [factor, setFactor] = useState<string | null | undefined>(undefined);
  const [setup, setSetup] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [billingTick, setBillingTick] = useState(0);

  useEffect(() => {
    enabledFactorId().then(setFactor, (e) => setMessage(errorText(e)));
  }, []);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await task();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="authaly-dash min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <button type="button" onClick={onQuran} className="authaly-hero flex w-full items-center gap-3 text-left">
        <BookOpen className="h-8 w-8" />
        <span className="flex-1">
          <span className="block text-lg font-bold">Quran Hub</span>
          <span className="block text-xs opacity-80">Read and recite to your teacher</span>
        </span>
        <ChevronRight className="h-5 w-5" />
      </button>

      <form
        className="authaly-glass space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await updateName(userId, draft);
            onName(draft.trim());
            setSaved('Saved.');
          });
        }}
      >
        <h2 className="flex items-center gap-2 font-bold"><User className="h-5 w-5 text-[#0055FF]" /> Profile</h2>
        <AvatarPicker userId={userId} name={name} />
        <p className="text-sm text-slate-600">{email}</p>
        <input className={input} aria-label="Full name" required maxLength={80} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className={primary} disabled={busy}>Save name</button>
        {saved && <p role="status" className="text-sm text-emerald-700">{saved}</p>}
      </form>

      <GlassSetting />

      <ChatStylePanel />

      <Subscription audience="client" showHistory={false} onChanged={() => setBillingTick((t) => t + 1)} />
      <section className="authaly-glass space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5 text-[#0055FF]" /> Two-factor authentication</h2>
        {factor === undefined && <p className="text-sm text-slate-600">Checking…</p>}
        {factor && (
          <>
            <p className="text-sm font-semibold text-emerald-700">On. You will be asked for a code when you sign in.</p>
            <button type="button" className="text-sm font-bold text-red-600" disabled={busy} onClick={() => void run(async () => { await disableFactor(factor); setFactor(null); })}>
              Turn off
            </button>
          </>
        )}
        {factor === null && !setup && (
          <>
            <p className="text-sm text-slate-600">Add a code from an authenticator app (for example Google Authenticator).</p>
            <button type="button" className={primary} disabled={busy} onClick={() => void run(async () => setSetup(await startEnrolment()))}>Turn on</button>
          </>
        )}
        {setup && (
          <div className="space-y-3">
            <img src={setup.qr} alt="QR code for your authenticator app" className="mx-auto rounded-xl" />
            <p className="break-all text-center text-xs text-slate-600">On this phone, add this key by hand:<br /><b>{setup.secret}</b></p>
            <input className={`${input} text-center tracking-[0.5em]`} aria-label="6-digit code" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className={primary} disabled={busy || code.length !== 6} onClick={() => void run(async () => { await verifyCode(setup.factorId, code); setFactor(setup.factorId); setSetup(null); setCode(''); })}>
              Confirm
            </button>
          </div>
        )}
        {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      </section>

      <BillingHistory audience="client" refreshKey={billingTick} />

      <button type="button" className="authaly-glass flex w-full items-center justify-center gap-2 p-4 font-bold text-red-600" onClick={onSignOut}>
        <LogOut className="h-5 w-5" /> Sign out
      </button>
      <BrandFooter place="app" className="text-center text-xs text-slate-500" />
    </div>
  );
};
