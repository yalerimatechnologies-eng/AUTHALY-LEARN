import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { downloadQuran, PAGES, savedQuran, type Surah } from '../services/quranService';

const digits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** Loads the saved Quran, offering a one-time download when the device has none. */
export function useQuran() {
  const [surahs, setSurahs] = useState<Surah[] | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  React.useEffect(() => {
    savedQuran().then(setSurahs, () => setSurahs(null));
  }, []);
  const download = () => {
    setBusy(true);
    setProblem('');
    downloadQuran()
      .then(setSurahs, (e: Error) => setProblem(e.message))
      .finally(() => setBusy(false));
  };
  return { surahs, busy, problem, download };
}

export const QuranReader: React.FC<{ page: number; onPage: (page: number) => void }> = ({ page, onPage }) => {
  const { surahs, busy, problem, download } = useQuran();
  if (surahs === undefined) return <p role="status" className="p-6 text-center text-sm text-slate-500">Opening…</p>;
  if (!surahs) {
    return (
      <div className="authaly-glass space-y-3 p-6 text-center">
        <p className="font-bold">Download the Quran once</p>
        <p className="text-sm text-slate-600">All 604 pages are saved on this device.</p>
        <button type="button" disabled={busy} onClick={download} className="mx-auto flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0055FF] px-6 font-bold text-white disabled:opacity-60">
          <Download className="h-5 w-5" /> {busy ? 'Downloading…' : 'Download'}
        </button>
        {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      </div>
    );
  }

  const parts = surahs
    .map((s) => ({ surah: s, ayahs: s.ayahs.filter((a) => a.page === page) }))
    .filter((p) => p.ayahs.length > 0);
  const go = (n: number) => onPage(Math.min(PAGES, Math.max(1, n || 1)));
  const control = 'min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm font-semibold disabled:opacity-40';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select
          aria-label="Surah"
          className={`${control} min-w-0 flex-1`}
          value={parts[0]?.surah.number ?? 1}
          onChange={(e) => go(surahs[Number(e.target.value) - 1].ayahs[0].page)}
        >
          {surahs.map((s) => (
            <option key={s.number} value={s.number}>{s.number}. {s.englishName}</option>
          ))}
        </select>
        <input aria-label="Page number" type="number" min={1} max={PAGES} value={page} onChange={(e) => go(Number(e.target.value))} className={`${control} w-24`} />
      </div>

      <article dir="rtl" lang="ar" className="authaly-quran-page">
        {parts.map(({ surah, ayahs }) => (
          <section key={surah.number}>
            {ayahs[0].numberInSurah === 1 && <h3 className="authaly-quran-title">{surah.name}</h3>}
            <p>
              {ayahs.map((a) => (
                <React.Fragment key={a.numberInSurah}>
                  {a.text} <span className="authaly-quran-mark">﴿{digits(a.numberInSurah)}﴾</span>{' '}
                </React.Fragment>
              ))}
            </p>
          </section>
        ))}
        <footer>{digits(page)}</footer>
      </article>

      <div className="flex items-center justify-between" dir="rtl">
        <button type="button" className={`${control} flex items-center gap-1`} disabled={page <= 1} onClick={() => go(page - 1)}><ChevronRight className="h-4 w-4" /> السابق</button>
        <span className="text-xs text-slate-500" dir="ltr">Juz {parts[0]?.ayahs[0].juz} · Text: Tanzil / Al Quran Cloud</span>
        <button type="button" className={`${control} flex items-center gap-1`} disabled={page >= PAGES} onClick={() => go(page + 1)}>التالي <ChevronLeft className="h-4 w-4" /></button>
      </div>
    </div>
  );
};
