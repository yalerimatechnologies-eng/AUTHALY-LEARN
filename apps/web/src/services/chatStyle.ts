// How chat looks on this phone. The chat background and the two bubble colours are separate, and each person also picks
// a glass colour. Saved on the device and applied to the whole app.
export interface ChatStyle { bg: string | null; mine: string | null; theirs: string | null; glass: string }
const KEY = 'authaly.chat.style';
export const GLASS_COLOURS: Array<[string, string]> = [['Blue', '0, 140, 255'], ['Emerald', '16, 185, 129'], ['Violet', '139, 92, 246'], ['Rose', '244, 63, 94'], ['Amber', '245, 158, 11'], ['Teal', '20, 184, 166']];
export const DEFAULT_STYLE: ChatStyle = { bg: null, mine: null, theirs: null, glass: GLASS_COLOURS[0][1] };
const HEX = /^#[0-9a-fA-F]{6}$/;

export function loadStyle(): ChatStyle {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ChatStyle> | null;
    if (!j) return DEFAULT_STYLE;
    const hex = (v: unknown) => (typeof v === 'string' && HEX.test(v) ? v : null);
    const glass = GLASS_COLOURS.find(([, v]) => v === j.glass)?.[1] ?? DEFAULT_STYLE.glass;
    return { bg: hex(j.bg), mine: hex(j.mine), theirs: hex(j.theirs), glass };
  } catch { return DEFAULT_STYLE; }
}

const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const readable = (hex: string) => (lum(hex) > 0.45 ? '#0A0D14' : '#FFFFFF');

export function applyStyle(s: ChatStyle): void {
  const r = document.documentElement;
  const set = (k: string, v: string | null) => (v === null ? r.style.removeProperty(k) : r.style.setProperty(k, v));
  set('--glass-tint', s.glass);
  if (s.bg) { r.setAttribute('data-chat-bg', ''); set('--chat-bg', `radial-gradient(circle at 20% 15%, rgba(255,255,255,0.18), transparent 45%), ${s.bg}`); } else { r.removeAttribute('data-chat-bg'); set('--chat-bg', null); }
  set('--bubble-mine', s.mine); set('--bubble-mine-text', s.mine ? readable(s.mine) : null);
  set('--bubble-theirs', s.theirs); set('--bubble-theirs-text', s.theirs ? readable(s.theirs) : null);
}
export function saveStyle(s: ChatStyle): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* optional */ }
  applyStyle(s);
}
try { applyStyle(loadStyle()); } catch { /* no page yet */ }
