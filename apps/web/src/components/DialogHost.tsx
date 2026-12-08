import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, CheckCircle2, HelpCircle, Info, XCircle } from 'lucide-react';
import { currentDialog, finishDialog, subscribeDialogs, type DialogRequest } from '../services/dialogStore';

let mounted = false;
/** Puts the dialog layer on the page the first time a dialog is asked for. Nothing else needs to include it. */
export function mountDialogHost(): void {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  const el = document.createElement('div');
  el.id = 'authaly-dialogs';
  document.body.appendChild(el);
  createRoot(el).render(<DialogHost />);
}

const STYLE = `
@keyframes authalyPop { from { opacity: 0; transform: translateY(14px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes authalyFade { from { opacity: 0; } to { opacity: 1; } }
.authaly-dlg { animation: authalyPop .2s ease-out; }
.authaly-dlg-back { animation: authalyFade .15s ease-out; }
@media (prefers-reduced-motion: reduce) { .authaly-dlg, .authaly-dlg-back { animation: none; } }`;

function look(req: DialogRequest): { Icon: React.ElementType; ring: string; tint: string } {
  const tone = req.kind === 'notice' ? req.tone : req.kind === 'confirm' && req.tone === 'danger' ? 'danger' : 'normal';
  switch (tone) {
    case 'danger': return { Icon: AlertTriangle, ring: 'bg-red-50 text-red-600', tint: 'from-red-500/10' };
    case 'warning': return { Icon: AlertTriangle, ring: 'bg-amber-50 text-amber-600', tint: 'from-amber-400/10' };
    case 'error': return { Icon: XCircle, ring: 'bg-red-50 text-red-600', tint: 'from-red-500/10' };
    case 'success': return { Icon: CheckCircle2, ring: 'bg-emerald-50 text-emerald-600', tint: 'from-emerald-500/10' };
    case 'info': return { Icon: Info, ring: 'bg-blue-50 text-[#0055FF]', tint: 'from-[#0055FF]/10' };
    default: return { Icon: HelpCircle, ring: 'bg-blue-50 text-[#0055FF]', tint: 'from-[#0055FF]/10' };
  }
}

export const DialogHost: React.FC = () => {
  const req = useSyncExternalStore(subscribeDialogs, currentDialog, currentDialog);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const confirmBtn = useRef<HTMLButtonElement | null>(null);
  const cancelBtn = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!req) return undefined;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setText(req.kind === 'prompt' ? req.initial : '');
    setProblem('');
    const timer = window.setTimeout(() => {
      if (req.kind === 'prompt') field.current?.focus();
      else if (req.kind === 'confirm' && req.tone === 'danger') cancelBtn.current?.focus();
      else confirmBtn.current?.focus();
    }, 30);
    return () => { window.clearTimeout(timer); before?.focus?.(); };
  }, [req]);

  useEffect(() => {
    if (!req) return undefined;
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (req.kind === 'confirm') req.resolve(false);
      else if (req.kind === 'prompt') req.resolve(null);
      else req.resolve();
      finishDialog();
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [req]);

  if (!req) return <style>{STYLE}</style>;
  const { Icon, ring, tint } = look(req);

  const cancel = () => {
    if (req.kind === 'confirm') req.resolve(false);
    else if (req.kind === 'prompt') req.resolve(null);
    else req.resolve();
    finishDialog();
  };
  const accept = () => {
    if (req.kind === 'prompt') {
      const value = text.trim();
      if (req.required && !value) { setProblem('Please write something first.'); return; }
      req.resolve(value);
    } else if (req.kind === 'confirm') req.resolve(true);
    else req.resolve();
    finishDialog();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>('button, input, textarea')].filter((n) => !n.hasAttribute('disabled'));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const danger = req.kind === 'confirm' && req.tone === 'danger';
  const confirmLabel = req.kind === 'notice' ? req.okLabel : req.confirmLabel;
  const confirmClass = danger
    ? 'bg-red-600 text-white shadow-[0_4px_0_#991b1b] active:translate-y-[3px] active:shadow-none'
    : 'authaly-btn-3d text-white';
  const shared = 'authaly-input min-h-[46px] w-full rounded-xl px-3 text-base text-[#0A0D14]';

  return (
    <>
      <style>{STYLE}</style>
      <div
        className="authaly-dlg-back fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 p-4 backdrop-blur-sm sm:items-center"
        onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}
      >
        <div
          ref={box}
          role={req.kind === 'notice' ? 'dialog' : 'alertdialog'}
          aria-modal="true"
          aria-labelledby="authaly-dlg-title"
          aria-describedby="authaly-dlg-message"
          onKeyDown={onKey}
          className="authaly-dlg w-full max-w-sm overflow-hidden rounded-3xl bg-white text-[#0A0D14] shadow-[0_30px_80px_-20px_rgba(6,8,12,0.65)]"
        >
          <form
            onSubmit={(e) => { e.preventDefault(); accept(); }}
            className={`space-y-4 bg-gradient-to-b ${tint} to-transparent p-6 pb-5`}
          >
            <div className="flex items-start gap-3">
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${ring}`}><Icon className="h-6 w-6" aria-hidden="true" /></span>
              <div className="min-w-0 pt-0.5">
                <h2 id="authaly-dlg-title" className="text-lg font-extrabold leading-tight">{req.title}</h2>
                {req.message && <p id="authaly-dlg-message" className="mt-1 whitespace-pre-line break-words text-sm text-slate-600">{req.message}</p>}
              </div>
            </div>
            {req.kind === 'prompt' && (
              <div className="space-y-1">
                {req.multiline
                  ? <textarea ref={field as React.RefObject<HTMLTextAreaElement>} className={`${shared} py-2`} rows={3} maxLength={req.maxLength} value={text} placeholder={req.placeholder} aria-label={req.title} onChange={(e) => { setText(e.target.value); setProblem(''); }} />
                  : <input ref={field as React.RefObject<HTMLInputElement>} className={shared} maxLength={req.maxLength} value={text} placeholder={req.placeholder} aria-label={req.title} onChange={(e) => { setText(e.target.value); setProblem(''); }} />}
                {problem && <p role="alert" className="text-xs font-semibold text-red-700">{problem}</p>}
              </div>
            )}
            <div className={`grid gap-2 ${req.kind === 'notice' ? '' : 'grid-cols-2'}`}>
              {req.kind !== 'notice' && (
                <button ref={cancelBtn} type="button" onClick={cancel} className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
                  {req.cancelLabel}
                </button>
              )}
              <button ref={confirmBtn} type="submit" className={`min-h-[48px] rounded-xl px-3 text-sm font-bold ${confirmClass}`}>{confirmLabel}</button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
};

export default DialogHost;
