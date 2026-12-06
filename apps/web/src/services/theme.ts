// Light or dark appearance, remembered on this device. The page applies it before it paints (see index.html).
export type Theme = 'light' | 'dark';

export function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0B1220' : '#F2F4F8');
  try { localStorage.setItem('authaly.theme', theme); } catch { /* optional */ }
  window.dispatchEvent(new Event('authaly-theme'));
}
