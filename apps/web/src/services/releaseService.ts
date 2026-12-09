import { APP_VERSION, RELEASES_REPO } from '../appVersion';
import { getSupabaseClient } from './authService';

export interface LatestRelease {
  tag: string;
  name: string;
  publishedAt: string;
  pageUrl: string;
  apk: { url: string; size: number; downloads: number | null; name: string } | null;
  /** 'manifest' = the official release list kept by the owner. 'github' = fallback while no release is published there. */
  source: 'manifest' | 'github';
  id?: string;
  notes?: string;
  sha256?: string;
  minAndroid?: number;
  mandatory?: boolean;
}
export interface UpdatePolicy { updatesEnabled: boolean; checkOnStart: boolean; checkIntervalHours: number; bannerMessage: string }
export type ReleaseResult = { kind: 'ok'; release: LatestRelease; policy?: UpdatePolicy } | { kind: 'none' } | { kind: 'error'; reason: string };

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
async function fetchFromGithub(): Promise<ReleaseResult> {
  let result: ReleaseResult;
  try {
    const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(12000) });
    if (r.status === 404) result = { kind: 'none' };
    else if (r.status === 403 || r.status === 429) result = { kind: 'error', reason: 'Too many requests right now. Try again in a few minutes.' };
    else if (!r.ok) result = { kind: 'error', reason: `The release server answered with error ${r.status}.` };
    else {
      const j = (await r.json()) as { tag_name?: string; name?: string; published_at?: string; html_url?: string; assets?: Array<{ name: string; size: number; download_count: number; browser_download_url: string }> };
      const asset = (j.assets ?? []).find((a) => /\.apk$/i.test(a.name));
      result = j.tag_name
        ? { kind: 'ok', release: { source: 'github', tag: j.tag_name, name: j.name || j.tag_name, publishedAt: j.published_at ?? '', pageUrl: j.html_url ?? `https://github.com/${RELEASES_REPO}/releases`,
            apk: asset ? { url: asset.browser_download_url, size: asset.size, downloads: asset.download_count, name: asset.name } : null } }
        : { kind: 'none' };
    }
  } catch {
    result = { kind: 'error', reason: 'Could not reach the release server. Check your internet and try again.' };
  }
  return result;
}

/** An APK always lives at one address on GitHub, named after its version. */
export const apkUrlFor = (versionName: string): string => `https://github.com/${RELEASES_REPO}/releases/download/v${versionName}/authaly-${versionName}.apk`;
/** The saved link must belong to the version it is saved under. Otherwise the version name changes but the old file is served. */
const linkBelongsTo = (url: string, versionName: string): boolean => url.includes(versionName);

interface ManifestRelease { id: string; versionName: string; versionCode: number; notes: string; minAndroid: number; downloadUrl: string; sha256: string; sizeBytes: number | null; mandatory: boolean; publishedAt: string }

/** The one official list: the owner publishes here, and the website, the app and the Owner Portal all read it. */
async function fetchFromManifest(): Promise<ReleaseResult | null> {
  try {
    const { client } = getSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.rpc('latest_release');
    if (error || !data) return null;
    const d = data as { release: ManifestRelease | null; policy: UpdatePolicy | null };
    if (!d.release) return { kind: 'none' };
    const r = d.release;
    const linkOk = linkBelongsTo(r.downloadUrl, r.versionName);
    const apkLink = linkOk ? r.downloadUrl : apkUrlFor(r.versionName);
    return { kind: 'ok', policy: d.policy ?? undefined, release: {
      source: 'manifest', id: r.id, tag: `v${r.versionName}`, name: `Authaly ${r.versionName}`, publishedAt: r.publishedAt ?? '', pageUrl: '',
      notes: r.notes, sha256: linkOk ? r.sha256 : '', minAndroid: r.minAndroid, mandatory: r.mandatory,
      apk: { url: apkLink, size: linkOk ? r.sizeBytes ?? 0 : 0, downloads: null, name: apkLink.split('/').pop() ?? 'authaly.apk' } } };
  } catch { return null; }
}

export async function fetchLatestRelease(force = false): Promise<ReleaseResult> {
  if (!force) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { at: number; result: ReleaseResult } | null;
      if (saved && Date.now() - saved.at < MINUTES * 60000 && saved.result.kind !== 'error') return saved.result;
    } catch { /* optional */ }
  }
  let result = await fetchFromManifest();
  // If nothing is published in the official list yet (or it cannot be reached), look at GitHub so the page is never empty.
  if (!result || result.kind === 'none') {
    const g = await fetchFromGithub();
    result = g.kind === 'ok' || !result ? g : result;
  }
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), result })); } catch { /* optional */ }
  return result;
}

/** Android version of this phone as an API level, or null when unknown (a computer, for example). */
export function phoneApiLevel(): number | null {
  const m = /Android (\d+)/i.exec(navigator.userAgent);
  if (!m) return null;
  const major = Number(m[1]);
  const table: Record<number, number> = { 5: 21, 6: 23, 7: 24, 8: 26, 9: 28, 10: 29, 11: 30, 12: 31, 13: 33, 14: 34, 15: 35, 16: 36 };
  return table[major] ?? null;
}
export const isCompatible = (r: LatestRelease): boolean => { const l = phoneApiLevel(); return l === null || r.minAndroid === undefined || l >= r.minAndroid; };
export const isNativeApp = (): boolean => { const c = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor; return !!c?.isNativePlatform?.(); };

/** Best effort. A failure to record never blocks the person. */
export function logReleaseEvent(kind: 'check' | 'download_start' | 'download_fail' | 'incompatible' | 'check_fail', r: LatestRelease | null, detail = ''): void {
  try {
    const { client } = getSupabaseClient();
    if (!client) return;
    void client.rpc('release_event', { p_release: r?.id ?? null, p_kind: kind, p_source: isNativeApp() ? 'app' : 'web', p_app_version: APP_VERSION, p_detail: detail.slice(0, 200) || null }).then(() => undefined, () => undefined);
  } catch { /* optional */ }
}

// ---------- owner: manage releases ----------
export interface OwnerRelease { id: string; versionName: string; versionCode: number; notes: string; minAndroid: number; downloadUrl: string | null; sha256: string | null; sizeBytes: number | null; mandatory: boolean; status: 'draft' | 'published' | 'withdrawn'; withdrawReason: string | null; publishedAt: string | null; createdAt: string }
export interface OwnerReleaseData { releases: OwnerRelease[]; policy: { updates_enabled: boolean; check_on_start: boolean; check_interval_hours: number; banner_message: string } }
export interface ReleaseStats { last7days: Record<string, number>; recentErrors: Array<{ kind: string; source: string; appVersion: string | null; detail: string | null; at: string }>; audit: Array<{ action: string; at: string; by: string | null }> }

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(/does not exist|schema cache|Could not find/i.test(error.message) ? 'The release database file has not been run yet.' : error.message);
  return data as T;
}
export const ownerReleaseList = () => rpc<OwnerReleaseData>('owner_release_list');
export const ownerReleaseStats = () => rpc<ReleaseStats>('owner_release_stats');
export const ownerReleaseSave = (r: { id: string | null; name: string; code: number; notes: string; minAndroid: number; url: string; sha256: string; size: number | null; mandatory: boolean }) =>
  rpc<string>('owner_release_save', { p_id: r.id, p_name: r.name, p_code: r.code, p_notes: r.notes, p_min_android: r.minAndroid, p_url: r.url, p_sha256: r.sha256, p_size: r.size, p_mandatory: r.mandatory });
export const ownerReleaseTest = (id: string) => rpc<{ ok: boolean; problems: string[] }>('owner_release_test', { p_id: id });
export const ownerReleasePublish = (id: string) => rpc<void>('owner_release_publish', { p_id: id });
export const ownerReleaseWithdraw = (id: string, reason: string) => rpc<void>('owner_release_withdraw', { p_id: id, p_reason: reason });
export const ownerPolicySave = (p: { enabled: boolean; onStart: boolean; hours: number; message: string }) => rpc<void>('owner_policy_save', { p_enabled: p.enabled, p_on_start: p.onStart, p_hours: p.hours, p_message: p.message });

/** Reads the newest GitHub release so the owner does not have to type the link, size and checksum by hand. */
export async function githubDraft(): Promise<{ name: string; code: number; url: string; sha256: string; size: number; notes: string }> {
  const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(r.status === 404 ? 'No GitHub release found.' : `The release server answered with error ${r.status}.`);
  const j = (await r.json()) as { tag_name?: string; assets?: Array<{ name: string; size: number; digest?: string; browser_download_url: string }> };
  const a = (j.assets ?? []).find((x) => /\.apk$/i.test(x.name));
  if (!j.tag_name || !a) throw new Error('The newest GitHub release has no .apk file.');
  const name = j.tag_name.replace(/^v/, '');
  const [ma = 0, mi = 0, pa = 0] = name.split('.').map((n) => parseInt(n, 10) || 0);
  const sha = (a.digest ?? '').replace(/^sha256:/, '');
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('GitHub did not give a checksum for this file. Paste it by hand from the .sha256 file.');
  return { name, code: ma * 10000 + mi * 100 + pa, url: a.browser_download_url, sha256: sha, size: a.size, notes: '' };
}
