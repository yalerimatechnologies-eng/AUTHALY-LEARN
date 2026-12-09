// Servers that help two phones find each other. STUN alone fails on many mobile networks, so a relay (TURN) is added
// when the owner has set one up. It is asked from our own server, so the relay password never sits in the app.
import { getSupabaseClient } from './authService';

const STUN: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
// Built-in free relay, used only when the owner has not set up their own (Cloudflare keys). Class audio and video stay
// encrypted from phone to phone; the relay only forwards scrambled packets. The owner's own relay always wins when present.
const SHARED_RELAY: RTCIceServer = {
  urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp', 'turns:openrelay.metered.ca:443?transport=tcp'],
  username: 'openrelayproject', credential: 'openrelayproject',
};
export interface IceSet { servers: RTCIceServer[]; relay: boolean; shared?: boolean }

let saved: { at: number; set: IceSet } | null = null;
let pending: Promise<IceSet> | null = null;
const GOOD_MS = 20 * 60_000;
const RETRY_MS = 20_000;

function fromEnv(): RTCIceServer | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const url = env.VITE_TURN_URL;
  return url ? { urls: url.split(',').map((u) => u.trim()), username: env.VITE_TURN_USER ?? '', credential: env.VITE_TURN_PASS ?? '' } : null;
}

async function fetchOnce(): Promise<IceSet> {
  const own = fromEnv();
  if (own) return { servers: [...STUN, own], relay: true };
  try {
    const { client } = getSupabaseClient();
    if (!client) return { servers: [...STUN, SHARED_RELAY], relay: true, shared: true };
    const call = client.functions.invoke('turn-credentials', { body: {} });
    const timeout = new Promise<never>((_, reject) => { window.setTimeout(() => reject(new Error('timeout')), 6000); });
    const { data, error } = (await Promise.race([call, timeout])) as { data: { iceServers?: RTCIceServer[] } | null; error: unknown };
    const list = !error && Array.isArray(data?.iceServers) ? (data?.iceServers ?? []) : [];
    const hasRelay = list.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(String(u))));
    return hasRelay ? { servers: list, relay: true } : { servers: [...STUN, SHARED_RELAY], relay: true, shared: true };
  } catch {
    return { servers: [...STUN, SHARED_RELAY], relay: true, shared: true };
  }
}

/** Never throws. Remembers a good answer for a while and a failed one only briefly. */
export function loadIceServers(): Promise<IceSet> {
  if (saved && Date.now() - saved.at < (saved.set.relay ? GOOD_MS : RETRY_MS)) return Promise.resolve(saved.set);
  pending ??= fetchOnce().then((set) => { saved = { at: Date.now(), set }; pending = null; return set; });
  return pending;
}
