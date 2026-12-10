import { getSupabaseClient } from './authService';

// Raised hands and "you may speak" are saved in the database as before. This small signal only tells the other side to look
// at once, instead of waiting for its next check. It carries no authority: whoever receives it asks the database, which decides.
const CHANNEL = 'authaly-live-hands';
type Handler = { hand?: () => void; speak?: (userId: string) => void };
const handlers = new Set<Handler>();
type Ch = { send: (m: { type: 'broadcast'; event: string; payload: unknown }) => Promise<unknown> };
let channel: (Ch & { __ready: boolean }) | null = null;
let ready: Promise<void> = Promise.resolve();

function open(): void {
  if (channel) return;
  try {
    const { client } = getSupabaseClient();
    if (!client) return;
    const ch = client.channel(CHANNEL, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'hand' }, () => handlers.forEach((h) => h.hand?.()));
    ch.on('broadcast', { event: 'speak' }, ({ payload }: { payload?: { user?: unknown } }) => {
      const id = typeof payload?.user === 'string' ? payload.user : '';
      if (id) handlers.forEach((h) => h.speak?.(id));
    });
    ready = new Promise<void>((ok) => { ch.subscribe((s: string) => { if (s === 'SUBSCRIBED') ok(); }); });
    channel = Object.assign(ch as unknown as Ch, { __ready: true });
  } catch { channel = null; }
}

export function listenHands(h: Handler): () => void {
  handlers.add(h); open();
  return () => { handlers.delete(h); };
}
async function send(event: string, payload: unknown): Promise<void> {
  open();
  if (!channel) return;
  try { await Promise.race([ready, new Promise((r) => setTimeout(r, 3000))]); await channel.send({ type: 'broadcast', event, payload }); } catch { /* the normal check still finds it */ }
}
export const signalHand = (): void => { void send('hand', {}); };
export const signalSpeak = (user: string): void => { void send('speak', { user }); };
