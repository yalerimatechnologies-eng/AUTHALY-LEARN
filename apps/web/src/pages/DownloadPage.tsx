import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, BookOpen, CheckCircle2, Download, ExternalLink, Globe, Layers, Mic, RefreshCw, ShieldCheck, Smartphone, Sparkles, Video } from 'lucide-react';
import { APP_VERSION } from '../appVersion';
import { fetchLatestRelease, isCompatible, isNativeApp, isNewer, logReleaseEvent, type ReleaseResult } from '../services/releaseService';
import { LogoLoader } from '../components/LogoLoader';
import { BrandFooter, BrandLogo, BrandName } from '../components/Brand';

const FEATURES: Array<[string, string, React.ElementType]> = [
  ['Live video classes', 'See and hear your teacher. Raise a hand to speak.', Video],
  ['Voice messages', 'Clear voice chat with a moving wave and speed control.', Mic],
  ['Quran Hub', 'Read the Quran and talk to your teacher while you read.', BookOpen],
  ['Class alerts', 'Your phone rings when your class starts.', BellRing],
  ['Light and dark', 'Comfortable at day and at night.', Sparkles],
  ['Private and secure', 'Your account is protected with optional two-step login.', ShieldCheck],
];

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const DownloadPage: React.FC = () => {
  const [result, setResult] = useState<ReleaseResult | null>(null);
  const [checked, setChecked] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async (force: boolean) => {
    setBusy(true);
    const r = await fetchLatestRelease(force);
    setResult(r);
    setBusy(false);
    return r;
  }, []);
  useEffect(() => { void load(false).then((r) => { if (r.kind === 'error') logReleaseEvent('check_fail', null, r.reason); }); }, [load]);

  const check = async () => {
    const r = await load(true);
    if (r.kind === 'error') logReleaseEvent('check_fail', null, r.reason); else logReleaseEvent('check', r.kind === 'ok' ? r.release : null);
    if (r.kind === 'ok') setChecked(isNewer(r.release) ? `Update available: ${r.release.tag}. Tap Download.` : `You already have the newest version (${APP_VERSION}).`);
    else if (r.kind === 'none') setChecked('No release has been published yet.');
    else setChecked(r.reason);
  };

  // The phone leans toward your finger or mouse.
  const lean = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stage.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    el.style.setProperty('--ry', `${((e.clientX - b.left) / b.width - 0.5) * 26}deg`);
    el.style.setProperty('--rx', `${-((e.clientY - b.top) / b.height - 0.5) * 18}deg`);
  };
  const rest = () => { stage.current?.style.setProperty('--ry', '-14deg'); stage.current?.style.setProperty('--rx', '6deg'); };

  const apk = result?.kind === 'ok' ? result.release.apk : null;
  const update = isNativeApp() && result?.kind === 'ok' && isNewer(result.release);
  const compatible = result?.kind === 'ok' ? isCompatible(result.release) : true;

  return (
    <div className="dl-page">
      <div className="dl-bg" aria-hidden="true">
        <div className="dl-grid" />
        <span className="dl-orb dl-orb-a" /><span className="dl-orb dl-orb-b" /><span className="dl-orb dl-orb-c" />
        {Array.from({ length: 18 }, (_, i) => <i key={i} className="dl-spark" style={{ ['--i' as string]: i }} />)}
      </div>

      <header className="dl-top">
        <a href="/" className="flex items-center gap-2 font-extrabold tracking-[0.18em] text-white"><BrandLogo alt="" width={36} height={36} className="h-9 w-9" /> <BrandName className="uppercase" /></a>
        <a href="/" className="dl-ghost flex min-h-[40px] items-center gap-2 px-4 text-sm font-bold"><Globe className="h-4 w-4" /> Open web app</a>
      </header>

      <main className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-10 pt-6 lg:grid-cols-2 lg:pt-14">
        <section className="dl-rise space-y-6 text-center lg:text-left">
          <span className="dl-chip mx-auto inline-flex items-center gap-2 lg:mx-0"><span className="dl-live-dot" /> Version {result?.kind === 'ok' ? result.release.tag.replace(/^v/, '') : APP_VERSION}</span>
          <h1 className="text-4xl font-black leading-[1.05] text-white sm:text-6xl">Your classroom,<br /><span className="dl-gradient-text">in your pocket.</span></h1>
          <p className="mx-auto max-w-md text-base text-slate-300 lg:mx-0">Authaly brings live classes, voice chat, quizzes and the Quran Hub to your phone, built for light data use.</p>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start">
            {apk ? (
              <a href={apk.url} download onClick={() => { if (result?.kind === 'ok') logReleaseEvent(compatible ? 'download_start' : 'incompatible', result.release); }} className="dl-cta flex min-h-[56px] items-center justify-center gap-3 px-8 text-base font-extrabold text-white">
                <Download className="h-5 w-5" /> {update ? `Update to ${result.kind === 'ok' ? result.release.tag : ''}` : 'Download for Android'}
              </a>
            ) : (
              <button type="button" disabled className="dl-cta flex min-h-[56px] cursor-not-allowed items-center justify-center gap-3 px-8 text-base font-extrabold text-white opacity-60">
                <Smartphone className="h-5 w-5" /> {result === null ? 'Checking…' : result.kind === 'error' ? 'Could not check. Tap Check for updates' : 'Android file not published yet'}
              </button>
            )}
            <button type="button" onClick={() => void check()} disabled={busy} className="dl-ghost flex min-h-[56px] items-center justify-center gap-2 px-6 text-base font-bold disabled:opacity-60">
              <RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} /> Check for updates
            </button>
          </div>
          {!compatible && result?.kind === 'ok' && <p role="alert" className="text-sm font-semibold text-amber-300">This version needs Android {result.release.minAndroid} or newer (API level). Your phone may be too old.</p>}
          {checked && <p role="status" className="flex items-center justify-center gap-2 text-sm font-semibold text-cyan-200 lg:justify-start"><CheckCircle2 className="h-4 w-4" /> {checked}</p>}
          <p className="text-xs text-slate-400">The Android file is published by Yalerima Technologies. You may need to allow installs from your browser the first time.</p>
        </section>

        <section className="dl-rise dl-late flex justify-center" aria-hidden="true">
          <div ref={stage} className="dl-stage" onPointerMove={lean} onPointerLeave={rest} onPointerCancel={rest}>
            <div className="dl-ring dl-ring-1" /><div className="dl-ring dl-ring-2" />
            <div className="dl-phone">
              <div className="dl-notch" />
              <div className="dl-screen">
                <div className="flex h-full flex-col items-center justify-center gap-5 px-4">
                  <LogoLoader light />
                  <div className="w-full space-y-2">
                    <div className="dl-skel h-3 w-3/4" /><div className="dl-skel h-3 w-full" /><div className="dl-skel h-3 w-2/3" />
                  </div>
                  <div className="dl-bars">{Array.from({ length: 16 }, (_, i) => <b key={i} style={{ ['--i' as string]: i }} />)}</div>
                </div>
              </div>
              <span className="dl-glare" />
            </div>
            <span className="dl-float dl-float-a"><Video className="h-4 w-4" /> Live class</span>
            <span className="dl-float dl-float-b"><Mic className="h-4 w-4" /> Voice</span>
            <span className="dl-float dl-float-c"><BookOpen className="h-4 w-4" /> Quran</span>
          </div>
        </section>
      </main>

      <section className="relative z-10 mx-auto max-w-6xl px-5" aria-label="Latest release">
        <div className="dl-flat flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-6">
          <span className="flex items-center gap-2 font-extrabold tracking-wide text-emerald-300"><span className="dl-live-dot" /> {result?.kind === 'ok' && result.release.source === 'manifest' ? 'LIVE FROM AUTHALY RELEASES' : 'LATEST BUILD'}</span>
          {result === null && <span className="dl-skel h-4 w-56" role="status" aria-label="Loading release" />}
          {result?.kind === 'ok' && (
            <>
              <span className="font-bold text-white">Latest release {result.release.tag}</span>
              {result.release.publishedAt && <span className="text-slate-300">Published {new Date(result.release.publishedAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
              {result.release.apk ? <span className="text-slate-300">{result.release.apk.size > 0 ? size(result.release.apk.size) : ''}{result.release.apk.downloads !== null ? ` · ${result.release.apk.downloads} downloads` : ''}</span> : <span className="text-amber-300">No Android file attached yet</span>}
              <a href="/release-notes" className="flex items-center gap-1 font-bold text-cyan-300 sm:ml-auto">What's new <ExternalLink className="h-3.5 w-3.5" /></a>
            </>
          )}
          {result?.kind === 'none' && <span className="text-slate-300">No release has been published yet. This page will show it as soon as one is.</span>}
          {result?.kind === 'error' && <span className="text-amber-300">{result.reason}</span>}
        </div>
      </section>

      {result?.kind === 'ok' && (result.release.notes || result.release.sha256) && (
        <section className="relative z-10 mx-auto max-w-6xl px-5 pt-4" aria-label="Release details">
          <div className="dl-card space-y-2 text-sm text-slate-200">
            {result.release.notes && <><h2 className="font-extrabold text-white">What is new in {result.release.tag}</h2><p className="whitespace-pre-line">{result.release.notes}</p></>}
            {result.release.sha256 && <p className="break-all text-xs text-slate-400">SHA-256 checksum of the file: <span className="select-all font-mono text-slate-200">{result.release.sha256}</span></p>}
          </div>
        </section>
      )}

      <section className="relative z-10 mx-auto max-w-6xl px-5 py-14" aria-label="Features">
        <h2 className="mb-8 text-center text-2xl font-black text-white sm:text-3xl">Made for learning</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([title, text, Icon], i) => (
            <article key={title} className="dl-card" style={{ ['--d' as string]: `${i * 80}ms` }}>
              <span className="dl-icon"><Icon className="h-6 w-6" /></span>
              <h3 className="mt-4 font-extrabold text-white">{title}</h3>
              <p className="mt-1 text-sm text-slate-300">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="relative z-10 mx-auto max-w-4xl px-5 pb-16" aria-label="How to install">
        <div className="dl-card">
          <h2 className="flex items-center gap-2 text-xl font-black text-white"><Layers className="h-5 w-5" /> Install in three steps</h2>
          <ol className="mt-4 grid gap-4 text-sm text-slate-200 sm:grid-cols-3">
            <li><b className="dl-num">1</b> Tap <b>Download for Android</b> when it is available, or open Authaly in your browser now.</li>
            <li><b className="dl-num">2</b> Open the downloaded file and allow the install if your phone asks.</li>
            <li><b className="dl-num">3</b> Sign in. No file yet? In your browser menu choose <b>Add to Home screen</b> to use Authaly like an app.</li>
          </ol>
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/10 px-5 py-8 text-center text-sm text-slate-400">
        <BrandLogo alt="" width={40} height={40} className="mx-auto mb-3 h-10 w-10 opacity-90" />
        <BrandFooter place="download" className="text-slate-200" />
        <p className="mt-1 text-xs"><BrandName /> {APP_VERSION}</p>
      </footer>
    </div>
  );
};

export default DownloadPage;
