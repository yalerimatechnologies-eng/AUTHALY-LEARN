import { APP_VERSION, RELEASES_REPO } from '../appVersion';

export interface LatestRelease {
  tag: string;
  name: string;
  publishedAt: string;
  pageUrl: string;
  apk: { url: string; size: number; downloads: number; name: string } | null;
}
export type ReleaseResult = { kind: 'ok'; release: LatestRelease } | { kind: 'none' } | { kind: 'error'; reason: string };

const KEY = 'authaly.release.cache';
const MINUTES = 10;

/** "v3.10" is newer than "3.9". Only digits and dots count. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^[^\d]*/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export const isNewer = (release: LatestRelease): boolean => compareVersions(release.tag, APP_VERSION) > 0;

// Reads the newest published release straight from GitHub. Nothing here is invented: no release means no download.
export async function fetchLatestRelease(force = false): Promise<ReleaseResult> {
  if (!force) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { at: number; result: ReleaseResult } | null;
      if (saved && Date.now() - saved.at < MINUTES * 60000 && saved.result.kind !== 'error') return saved.result;
    } catch { /* optional */ }
  }
  let result: ReleaseResult;
  try {
    const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(12000) });
    if (r.status === 404) result = { kind: 'none' };
    else if (r.status === 403 || r.status === 429) result = { kind: 'error', reason: 'GitHub is limiting requests right now. Try again in a few minutes.' };
    else if (!r.ok) result = { kind: 'error', reason: `GitHub answered with error ${r.status}.` };
    else {
      const j = (await r.json()) as { tag_name?: string; name?: string; published_at?: string; html_url?: string; assets?: Array<{ name: string; size: number; download_count: number; browser_download_url: string }> };
      const asset = (j.assets ?? []).find((a) => /\.apk$/i.test(a.name));
      result = j.tag_name
        ? { kind: 'ok', release: { tag: j.tag_name, name: j.name || j.tag_name, publishedAt: j.published_at ?? '', pageUrl: j.html_url ?? `https://github.com/${RELEASES_REPO}/releases`,
            apk: asset ? { url: asset.browser_download_url, size: asset.size, downloads: asset.download_count, name: asset.name } : null } }
        : { kind: 'none' };
    }
  } catch {
    result = { kind: 'error', reason: 'Could not reach GitHub. Check your internet and try again.' };
  }
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), result })); } catch { /* optional */ }
  return result;
}
