// The installed app asks our website for a small style file, so look-and-feel tweaks can arrive without a new download.
// If the website cannot be reached the app simply keeps the design it was built with.
const URL_BASE = 'https://authaly-learn-yalerima-2026.web.app/live-design.css';
try {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${URL_BASE}?h=${Math.floor(Date.now() / 3600000)}`;
    link.setAttribute('data-live-design', '1');
    document.head.appendChild(link);
  }
} catch { /* keep the built-in design */ }
export {};
