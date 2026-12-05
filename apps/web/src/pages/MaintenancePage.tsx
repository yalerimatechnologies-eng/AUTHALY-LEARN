import React from 'react';

export const MaintenancePage: React.FC = () => {
  return (
    <main className="min-h-screen bg-[#080D18] text-white flex items-center justify-center px-5 py-12">
      <section className="w-full max-w-2xl text-center">
        <div className="mx-auto mb-8 flex h-20 w-20 items-center justify-center rounded-3xl border border-[#3575FF]/40 bg-[#10244B] shadow-lg shadow-blue-950/40">
          <svg
            viewBox="0 0 48 48"
            width="42"
            height="42"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M19 8a12 12 0 0 0 15 15L20 37a5 5 0 0 1-7-7l14-14A12 12 0 0 0 19 8Z"
              stroke="#77A5FF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="m29 8 3-3 11 11-3 3"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <p className="mb-4 text-xs font-bold uppercase tracking-[0.3em] text-[#8CB4FF]">
          AUTHALY · SYSTEM NOTICE
        </p>

        <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
          We’ll be back soon.
        </h1>

        <p className="mx-auto mt-6 max-w-xl text-base leading-8 text-slate-300 sm:text-lg">
          Authaly is undergoing scheduled maintenance to improve reliability,
          performance, and your learning experience.
        </p>

        <div className="mx-auto mt-9 flex max-w-md items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-4 text-left">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-60" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-blue-400" />
          </span>
          <div>
            <p className="text-sm font-semibold text-white">
              Maintenance in progress
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              Please check back shortly. Thank you for your patience.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-8 min-h-12 rounded-xl bg-[#2463EB] px-7 py-3 text-sm font-semibold text-white transition hover:bg-[#3978FF] focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2 focus:ring-offset-[#080D18]"
        >
          Check again
        </button>

        <footer className="mt-16 border-t border-white/10 pt-6 text-xs leading-6 text-slate-500">
          <p className="font-semibold tracking-wide text-slate-300">AUTHALY</p>
          <p>Learning technology by Yalerima Technologies Limited</p>
          <p className="mt-2">Thank you for being part of our learning community.</p>
        </footer>
      </section>
    </main>
  );
};
