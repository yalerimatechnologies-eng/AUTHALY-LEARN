import { useEffect, useState } from 'react';
import { getSupabaseClient } from './authService';

// The look and wording the owner publishes. Every device reads the published version, so a change reaches everyone.
export interface SiteConfig {
  colors: { bg: string; surface: string; text: string; border: string; accent: string };
  skeleton: { base: string; highlight: string; style: 'sweep' | 'pulse' | 'still'; seconds: number };
  shape: { cardRadius: number; buttonRadius: number; shadow: 'none' | 'soft' | 'deep' };
  type: { scale: number };
  student: { headline: string; cardOrder: string[]; cardsHidden: string[]; labels: Record<string, string> };
  maintenance: { on: boolean; message: string };
  brand: Brand;
}

// The name, logo and footer the owner publishes. A device that cannot reach the server keeps the last one it saw.
export interface Brand {
  name: string;
  logo: string | null; // a file in the public "branding" storage folder, never a web address
  footer: { poweredBy: string; company: string; notice: string; yearMode: 'fixed' | 'auto'; year: number; show: { login: boolean; app: boolean; download: boolean; maintenance: boolean } };
}
export type FooterPlace = keyof Brand['footer']['show'];
export const DEFAULT_LOGO = '/brand/logo-256.webp';
export const DEFAULT_BRAND: Brand = {
  name: 'Authaly',
  logo: null,
  footer: { poweredBy: 'Powered By', company: 'Yalerima Technologies Limited', notice: 'All Rights Reserved.', yearMode: 'fixed', year: 2026, show: { login: true, app: true, download: true, maintenance: true } },
};

export const CARD_IDS: Array<[string, string]> = [
  ['classes', 'Classes attended'], ['days', 'Days active'], ['quizzes_done', 'Quizzes done'],
  ['average', 'Average score'], ['lessons', 'Lessons'], ['quizzes_open', 'Quizzes open'],
];
export const TAB_IDS: Array<[string, string]> = [['home', 'Home'], ['lessons', 'Lessons'], ['quizzes', 'Quizzes'], ['news', 'News'], ['live', 'Live'], ['chat', 'Chat']];

export const DEFAULT_CONFIG: SiteConfig = {
  colors: { bg: '#F8FAFC', surface: '#FFFFFF', text: '#0A0D14', border: '#E2E8F0', accent: '#0055FF' },
  skeleton: { base: '#E2E8F0', highlight: '#F8FAFC', style: 'sweep', seconds: 1.4 },
  shape: { cardRadius: 22, buttonRadius: 14, shadow: 'soft' },
  type: { scale: 1 },
  student: {
    headline: 'Your learning today',
    cardOrder: CARD_IDS.map(([id]) => id),
    cardsHidden: [],
    labels: Object.fromEntries(TAB_IDS),
  },
  maintenance: { on: false, message: '' },
  brand: DEFAULT_BRAND,
};

const KEY = 'authaly.site.config';
const EVENT = 'authaly-site-config';
let current: SiteConfig = DEFAULT_CONFIG;
let published: SiteConfig = DEFAULT_CONFIG;
let version = 0;

const HEX = /^#[0-9A-Fa-f]{6}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const LOGO_PATH = /^logos\/[A-Za-z0-9._-]{1,80}$/;
const LOGO_TYPE = /\.(png|jpe?g|webp)$/i;
// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[<>\u0000-\u001f]/;

export function sanitizeBrand(raw: unknown): Brand {
  const d = DEFAULT_BRAND;
  if (!isObj(raw)) return d;
  const f = isObj(raw.footer) ? raw.footer : {};
  const show = isObj(f.show) ? f.show : {};
  const text = (v: unknown, lo: number, hi: number, fallback: string) => (typeof v === 'string' && v.trim().length >= lo && v.length <= hi && !BAD_TEXT.test(v) ? v.trim() : fallback);
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const logo = typeof raw.logo === 'string' && LOGO_PATH.test(raw.logo) && LOGO_TYPE.test(raw.logo) ? raw.logo : null;
  const year = typeof f.year === 'number' && Number.isInteger(f.year) && f.year >= 2000 && f.year <= 2100 ? f.year : d.footer.year;
  return {
    name: text(raw.name, 1, 40, d.name),
    logo,
    footer: {
      poweredBy: text(f.poweredBy, 1, 40, d.footer.poweredBy),
      company: text(f.company, 1, 80, d.footer.company),
      notice: typeof f.notice === 'string' ? text(f.notice, 0, 120, d.footer.notice) : d.footer.notice,
      yearMode: f.yearMode === 'auto' ? 'auto' : 'fixed',
      year,
      show: { login: flag(show.login, true), app: flag(show.app, true), download: flag(show.download, true), maintenance: flag(show.maintenance, true) },
    },
  };
}

/** The two footer lines exactly as people see them. */
export function footerLines(b: Brand, now: Date = new Date()): { powered: string; copyright: string } {
  const year = b.footer.yearMode === 'auto' ? now.getFullYear() : b.footer.year;
  return { powered: `${b.footer.poweredBy} ${b.footer.company}`, copyright: `© ${year} ${b.footer.company}${b.footer.notice ? ` ${b.footer.notice}` : ''}` };
}

/** Where the picture is. Falls back to the built-in logo when none is set or the storage cannot be reached. */
export function logoSrc(b: Brand): string {
  if (!b.logo) return DEFAULT_LOGO;
  try {
    const { client } = getSupabaseClient();
    return client?.storage.from('branding').getPublicUrl(b.logo).data.publicUrl ?? DEFAULT_LOGO;
  } catch { return DEFAULT_LOGO; }
}

// Settings from the server are re-checked here, so a damaged value can never break the page.
export function sanitize(raw: unknown): SiteConfig {
  if (!isObj(raw)) return DEFAULT_CONFIG;
  const d = DEFAULT_CONFIG;
  const c = isObj(raw.colors) ? raw.colors : {};
  const sk = isObj(raw.skeleton) ? raw.skeleton : {};
  const sh = isObj(raw.shape) ? raw.shape : {};
  const ty = isObj(raw.type) ? raw.type : {};
  const st = isObj(raw.student) ? raw.student : {};
  const mt = isObj(raw.maintenance) ? raw.maintenance : {};
  const hex = (v: unknown, f: string) => (typeof v === 'string' && HEX.test(v) ? v : f);
  const num = (v: unknown, lo: number, hi: number, f: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : f);
  const ids = CARD_IDS.map(([id]) => id);
  const order = Array.isArray(st.cardOrder) ? st.cardOrder.filter((x): x is string => typeof x === 'string' && ids.includes(x)) : [];
  const fullOrder = [...new Set([...order, ...ids])];
  const hidden = Array.isArray(st.cardsHidden) ? st.cardsHidden.filter((x): x is string => typeof x === 'string' && ids.includes(x)) : [];
  const labels = { ...d.student.labels };
  if (isObj(st.labels)) for (const [k] of TAB_IDS) { const v = st.labels[k]; if (typeof v === 'string' && v.trim() && v.length <= 14 && !/[<>]/.test(v)) labels[k] = v; }
  const style = sk.style === 'pulse' || sk.style === 'still' ? sk.style : 'sweep';
  const shadow = sh.shadow === 'none' || sh.shadow === 'deep' ? sh.shadow : 'soft';
  const head = typeof st.headline === 'string' && st.headline.trim() && st.headline.length <= 60 && !/[<>]/.test(st.headline) ? st.headline : d.student.headline;
  const message = typeof mt.message === 'string' && mt.message.length <= 200 && !/[<>]/.test(mt.message) ? mt.message : '';
  return {
    colors: { bg: hex(c.bg, d.colors.bg), surface: hex(c.surface, d.colors.surface), text: hex(c.text, d.colors.text), border: hex(c.border, d.colors.border), accent: hex(c.accent, d.colors.accent) },
    skeleton: { base: hex(sk.base, d.skeleton.base), highlight: hex(sk.highlight, d.skeleton.highlight), style, seconds: num(sk.seconds, 0.6, 4, d.skeleton.seconds) },
    shape: { cardRadius: num(sh.cardRadius, 0, 32, d.shape.cardRadius), buttonRadius: num(sh.buttonRadius, 0, 32, d.shape.buttonRadius), shadow },
    type: { scale: num(ty.scale, 0.9, 1.2, 1) },
    student: { headline: head, cardOrder: fullOrder, cardsHidden: hidden.length < ids.length ? hidden : [], labels },
    maintenance: { on: mt.on === true && message.length > 0, message },
    brand: sanitizeBrand(raw.brand),
  };
}

// Light theme only: the dark theme keeps its own colours.
export function cssFor(cfg: SiteConfig): string {
  const L = "html:not([data-theme='dark'])";
  const { colors: c, skeleton: s, shape: p } = cfg;
  const anim = s.style === 'sweep' ? `authaly-sweep ${s.seconds}s linear infinite` : s.style === 'pulse' ? `authaly-pulse ${s.seconds}s ease-in-out infinite` : 'none';
  const skBg = s.style === 'sweep' ? `linear-gradient(100deg, ${s.base} 40%, ${s.highlight} 50%, ${s.base} 60%) 0 0 / 200% 100%` : s.base;
  const shadow = p.shadow === 'none' ? 'none' : p.shadow === 'deep' ? '0 26px 44px -18px rgba(6, 18, 43, 0.7)' : '';
  return [
    `${L}{font-size:${Math.round(cfg.type.scale * 1000) / 10}%}`,
    `${L} body,${L} .bg-\\[\\#F8FAFC\\],${L} .bg-silver-100{background-color:${c.bg}}`,
    `${L} .bg-white{background-color:${c.surface}}`,
    `${L} body,${L} .text-\\[\\#0A0D14\\],${L} .text-charcoal-900{color:${c.text}}`,
    `${L} .border-\\[\\#E2E8F0\\],${L} .border-silver-200,${L} .border-silver-300{border-color:${c.border}}`,
    `${L} .text-\\[\\#0055FF\\],${L} .text-electric-blue{color:${c.accent}}`,
    `${L} .bg-\\[\\#0055FF\\]{background-color:${c.accent}}`,
    `${L} .border-\\[\\#0055FF\\]{border-color:${c.accent}}`,
    `${L} .authaly-hero{background:radial-gradient(circle at 90% 10%, rgba(0,200,255,0.45), transparent 45%), linear-gradient(135deg, #06122b, ${c.accent})}`,
    `${L} .authaly-nav-active{background:color-mix(in srgb, ${c.accent} 14%, transparent)}`,
    `${L} .rounded-2xl,${L} .rounded-3xl,${L} .authaly-glass{border-radius:${p.cardRadius}px}`,
    `${L} button.rounded-xl,${L} button.rounded-2xl,${L} .authaly-btn-3d{border-radius:${p.buttonRadius}px}`,
    shadow ? `${L} .authaly-glass,${L} .authaly-admin main section{box-shadow:${shadow}}` : '',
    `${L} .authaly-skeleton{background:${skBg};animation:${anim}}`,
    '@keyframes authaly-pulse{50%{opacity:.45}}',
  ].filter(Boolean).join('\n');
}

function paint(cfg: SiteConfig): void {
  let tag = document.getElementById('authaly-site-config') as HTMLStyleElement | null;
  if (!tag) { tag = document.createElement('style'); tag.id = 'authaly-site-config'; document.head.appendChild(tag); }
  tag.textContent = cssFor(cfg);
  try { document.title = cfg.brand.name; } catch { /* no page title to set */ }
}

function setCurrent(cfg: SiteConfig): void {
  current = cfg;
  paint(cfg);
  window.dispatchEvent(new Event(EVENT));
}

/** Owner preview: shows a draft on this page only. Pass null to go back to the published look. */
export function previewConfig(cfg: SiteConfig | null): void {
  setCurrent(cfg ?? published);
}

export function publishedConfig(): SiteConfig { return published; }

// First paint uses what this device saved last time, so the page does not flash the old look.
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { version: number; config: unknown } | null;
  if (saved && saved.config) { version = saved.version; published = sanitize(saved.config); current = published; paint(current); }
} catch { /* optional */ }

export async function refreshSiteConfig(): Promise<void> {
  const { client } = getSupabaseClient();
  if (!client) return;
  const { data, error } = await client.rpc('site_config_current');
  if (error || !isObj(data)) return;
  const v = typeof data.version === 'number' ? data.version : 0;
  if (v === version && published !== DEFAULT_CONFIG) return;
  version = v;
  published = data.config ? sanitize(data.config) : DEFAULT_CONFIG;
  try { localStorage.setItem(KEY, JSON.stringify({ version: v, config: data.config ?? null })); } catch { /* optional */ }
  setCurrent(published);
}

let started = false;
export function startSiteConfig(): void {
  if (started) return;
  started = true;
  void refreshSiteConfig();
  window.setInterval(() => { if (document.visibilityState === 'visible') void refreshSiteConfig(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshSiteConfig(); });
}

export function useSiteConfig(): SiteConfig {
  const [cfg, setCfg] = useState(current);
  useEffect(() => {
    const on = () => setCfg(current);
    window.addEventListener(EVENT, on);
    on();
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return cfg;
}
