// A glass highlight that slides under the active tab of every bottom navigation, and squeezes while a tab is pressed.
// It only draws. It never reads or changes what the navigation does.
const BLOB = 'lg-blob';

function place(nav: HTMLElement): void {
  let blob = nav.querySelector<HTMLElement>(`:scope > .${BLOB}`);
  const active = nav.querySelector<HTMLElement>('.authaly-nav-active');
  if (!active) { blob?.setAttribute('hidden', ''); return; }
  if (!blob) {
    blob = document.createElement('span');
    blob.className = BLOB;
    blob.setAttribute('aria-hidden', 'true');
    nav.prepend(blob);
  }
  if (getComputedStyle(nav).position === 'static') nav.style.position = 'relative'; // the highlight is positioned inside the bar
  const n = nav.getBoundingClientRect();
  const a = active.getBoundingClientRect();
  if (a.width === 0) return;
  blob.removeAttribute('hidden');
  blob.style.width = `${a.width}px`;
  blob.style.height = `${a.height}px`;
  blob.style.setProperty('--x', `${a.left - n.left + nav.scrollLeft}px`);
  blob.style.setProperty('--y', `${a.top - n.top}px`);
}

export function startLiquidNav(): void {
  let queued = false;
  const all = () => {
    queued = false;
    document.querySelectorAll<HTMLElement>('nav.authaly-glass-bar').forEach(place);
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(all); } };
  new MutationObserver(soon).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-current'] });
  window.addEventListener('resize', soon);
  window.addEventListener('authaly-glass', soon);
  const press = (on: boolean) => (e: Event) => {
    const nav = (e.target as HTMLElement | null)?.closest?.('nav.authaly-glass-bar');
    nav?.querySelector(`:scope > .${BLOB}`)?.classList.toggle('lg-press', on);
  };
  document.addEventListener('pointerdown', press(true), { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => document.addEventListener(t, (e) => {
    document.querySelectorAll(`nav.authaly-glass-bar > .${BLOB}`).forEach((b) => b.classList.remove('lg-press'));
    void e;
  }, { passive: true }));
  soon();
}
