import React from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { APP_VERSION } from '../appVersion';
import { RELEASE_NOTES } from '../services/releaseNotes';
import { BrandFooter, BrandLogo, BrandName } from '../components/Brand';

export const ReleaseNotesPage: React.FC = () => (
  <div className="dl-root min-h-screen">
    <header className="dl-top">
      <a href="/" className="flex items-center gap-2 font-extrabold tracking-[0.18em] text-white"><BrandLogo alt="" width={36} height={36} className="h-9 w-9" /> <BrandName className="uppercase" /></a>
      <a href="/download" className="dl-ghost flex min-h-[40px] items-center gap-2 px-4 text-sm font-bold"><ArrowLeft className="h-4 w-4" /> Download</a>
    </header>
    <main className="relative z-10 mx-auto max-w-2xl space-y-4 px-5 pb-12 pt-6">
      <h1 className="flex items-center gap-2 text-3xl font-black text-white"><Sparkles className="h-7 w-7 text-cyan-300" /> What's new</h1>
      <p className="text-sm text-slate-300">Everything that changed in <BrandName />, newest first.</p>
      {RELEASE_NOTES.map((n) => (
        <section key={n.version} className="dl-flat space-y-2 p-4" aria-label={`Version ${n.version}`}>
          <div className="flex items-center gap-2">
            <span className="dl-chip">Version {n.version}</span>
            {n.version === APP_VERSION && <span className="text-xs font-bold text-emerald-300">You are here</span>}
          </div>
          <h2 className="text-lg font-extrabold text-white">{n.title}</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-200">{n.items.map((i) => <li key={i}>{i}</li>)}</ul>
        </section>
      ))}
    </main>
    <BrandFooter place="download" className="relative z-10 pb-8 text-center text-xs text-slate-400" />
  </div>
);
