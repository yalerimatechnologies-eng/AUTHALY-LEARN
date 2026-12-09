// Liquid Glass look: ON gives translucent, layered surfaces. OFF gives clean solid surfaces with the same layout.
// The choice is remembered on this device and applies at once, without reloading the page.
export type GlassMode = 'on' | 'off';

const KEY = 'authaly.glass';

/** Phones with little memory or few cores get a lighter blur, so scrolling stays smooth. */
function weakDevice(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.deviceMemory !== undefined && n.deviceMemory <= 2) || (navigator.hardwareConcurrency !== undefined && navigator.hardwareConcurrency <= 4);
}

export function currentGlass(): GlassMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'on' || v === 'off') return v;
  } catch { /* storage can be unavailable */ }
  return 'on';
}

function paint(mode: GlassMode): void {
  const root = document.documentElement;
  root.setAttribute('data-glass', mode);
  root.setAttribute('data-glass-lite', weakDevice() ? '1' : '0');
}

export function applyGlass(mode: GlassMode): void {
  paint(mode);
  try { localStorage.setItem(KEY, mode); } catch { /* optional */ }
  window.dispatchEvent(new Event('authaly-glass'));
}

/** Called once when the page starts. While a text box has focus the keyboard is open, so heavy effects pause. */
export function startGlass(): void {
  paint(currentGlass());
  const root = document.documentElement;
  const typing = (e: Event) => {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) root.classList.toggle('lg-typing', e.type === 'focusin');
  };
  document.addEventListener('focusin', typing);
  document.addEventListener('focusout', typing);
}
