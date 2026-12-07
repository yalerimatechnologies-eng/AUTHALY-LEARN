// Phone and desktop alerts for new messages and posts while the app is open but out of sight.
// An alert when the app is fully closed needs push messages (Firebase), which is a separate setup.
interface NativeAlerts {
  requestPermissions: () => Promise<{ display: string }>;
  checkPermissions: () => Promise<{ display: string }>;
  schedule: (o: { notifications: Array<{ id: number; title: string; body: string; schedule?: { at: Date } }> }) => Promise<unknown>;
}
const native = (): NativeAlerts | null => {
  const c = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { LocalNotifications?: NativeAlerts } } }).Capacitor;
  return c?.isNativePlatform?.() ? c.Plugins?.LocalNotifications ?? null : null;
};

export type AlertState = 'on' | 'off' | 'blocked' | 'unsupported';

export async function alertState(): Promise<AlertState> {
  try {
    const n = native();
    if (n) { const p = await n.checkPermissions(); return p.display === 'granted' ? 'on' : p.display === 'denied' ? 'blocked' : 'off'; }
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked' : 'off';
  } catch { return 'unsupported'; }
}

/** Must be called from a tap. */
export async function turnOnAlerts(): Promise<AlertState> {
  try {
    const n = native();
    if (n) await n.requestPermissions();
    else if (typeof Notification !== 'undefined') await Notification.requestPermission();
  } catch { /* the state below tells the truth */ }
  return alertState();
}

let counter = 1;
export function showAlert(title: string, body: string, tag: string): void {
  if (document.visibilityState === 'visible') return; // the app itself already shows it
  try { navigator.vibrate?.([120, 60, 120]); } catch { /* optional */ }
  const n = native();
  if (n) { void n.schedule({ notifications: [{ id: (counter += 1), title, body: body.slice(0, 140), schedule: { at: new Date(Date.now() + 200) } }] }).catch(() => undefined); return; }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const note = new Notification(title, { body: body.slice(0, 140), icon: '/brand/logo-256.webp', tag });
    note.onclick = () => { window.focus(); note.close(); };
  } catch { /* some phones only allow alerts from a service worker */ }
}
