import { getSupabaseClient } from './authService';

// Student-to-student chat and group chat. The administrator can switch all of it off, block one student, or close one group.
// Everything read is kept on the phone, and messages written without internet wait in an outbox and are sent when the phone is back online.

export interface PeerStatus { dm: boolean; group: boolean; blocked: boolean; screenShare: boolean }
export interface Classmate { id: string; name: string }
export interface PeerThread { id: string; kind: 'dm' | 'group'; name: string | null; otherId: string | null; groupId: string | null; last: string | null; lastAt: string | null }
export interface PeerGroup { id: string; name: string; color: string; open: boolean; count: number }
export interface PeerMessage { id: string; threadId: string; senderId: string; senderName?: string | null; body: string; createdAt: string; clientId?: string | null; waiting?: boolean }

const db = () => {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
};

const keep = <T,>(key: string, value: T) => { try { localStorage.setItem(`authaly.peer.${key}`, JSON.stringify(value)); } catch { /* storage full or blocked */ } };
const recall = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(`authaly.peer.${key}`); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const uuid = (): string => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// Read with a fallback to what the phone remembered, so screens still open without internet.
async function cached<T>(key: string, load: () => Promise<T>, fallback: T): Promise<{ data: T; offline: boolean }> {
  try { const data = await load(); keep(key, data); return { data, offline: false }; } catch { return { data: recall<T>(key, fallback), offline: true }; }
}
const rpc = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
};

export const peerStatus = () => cached<PeerStatus>('status', () => rpc('peer_status'), { dm: true, group: true, blocked: false, screenShare: false });
export const classmates = () => cached<Classmate[]>('dir', async () => (await rpc<Classmate[] | null>('peer_directory')) ?? [], []);
export const myThreads = () => cached<PeerThread[]>('threads', async () => (await rpc<PeerThread[] | null>('peer_threads_mine')) ?? [], []);
export const myPeerGroups = () => cached<PeerGroup[]>('groups', async () => (await rpc<PeerGroup[] | null>('peer_groups_mine')) ?? [], []);
export const openDm = (otherId: string) => rpc<string>('peer_open_dm', { p_other: otherId });
export const openGroup = (groupId: string) => rpc<string>('peer_open_group', { p_group: groupId });

// ---- the outbox ----
interface Waiting { threadId: string; body: string; clientId: string; at: string; senderId: string }
const outbox = (): Waiting[] => recall<Waiting[]>('outbox', []);
export const waitingFor = (threadId: string): PeerMessage[] =>
  outbox().filter((w) => w.threadId === threadId).map((w) => ({ id: w.clientId, threadId, senderId: w.senderId, body: w.body, createdAt: w.at, clientId: w.clientId, waiting: true }));

let flushing = false;
export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const w of outbox()) {
      try {
        await rpc('peer_send', { p_thread: w.threadId, p_body: w.body, p_client_id: w.clientId });
        keep('outbox', outbox().filter((x) => x.clientId !== w.clientId));
        ping(w.threadId);
        sent += 1;
      } catch (e) {
        const text = e instanceof Error ? e.message : '';
        // The administrator closed the chat: drop it so it does not retry forever. A network problem keeps it for later.
        if (/closed|switched off|cannot|not in/i.test(text)) keep('outbox', outbox().filter((x) => x.clientId !== w.clientId));
        else break;
      }
    }
  } finally { flushing = false; }
  return sent;
}
if (typeof window !== 'undefined') window.addEventListener('online', () => { void flushOutbox(); });

export async function sendPeer(threadId: string, senderId: string, body: string): Promise<PeerMessage> {
  const text = body.trim();
  if (!text) throw new Error('Write something first.');
  const clientId = uuid();
  const w: Waiting = { threadId, body: text, clientId, at: new Date().toISOString(), senderId };
  keep('outbox', [...outbox(), w]);
  const sent = await flushOutbox();
  const still = outbox().some((x) => x.clientId === clientId);
  if (!still && sent === 0) throw new Error('This chat is closed right now.');
  return { id: clientId, threadId, senderId, body: text, createdAt: w.at, clientId, waiting: still };
}

export async function peerMessages(threadId: string): Promise<{ data: PeerMessage[]; offline: boolean }> {
  const r = await cached<PeerMessage[]>(`m.${threadId}`, async () => (await rpc<PeerMessage[] | null>('peer_messages_get', { p_thread: threadId, p_limit: 80 })) ?? [], []);
  const have = new Set(r.data.map((m) => m.clientId).filter(Boolean));
  return { data: [...r.data, ...waitingFor(threadId).filter((m) => !have.has(m.clientId))], offline: r.offline };
}

// Tell the other phones in the thread that something new arrived. Carries no message text.
const PING = 'authaly-peer-ping';
const listeners = new Set<(threadId: string) => void>();
let shared: { send: (m: { type: 'broadcast'; event: string; payload: unknown }) => Promise<unknown> } | null = null;
function channel() {
  if (shared) return shared;
  const { client } = getSupabaseClient();
  if (!client) return null;
  const ch = client.channel(PING, { config: { broadcast: { self: false } } });
  ch.on('broadcast', { event: 'peer' }, ({ payload }) => {
    const p = payload as { t?: string } | null;
    if (p && typeof p.t === 'string') listeners.forEach((f) => f(p.t as string));
  }).subscribe();
  shared = ch;
  return shared;
}
function ping(threadId: string) {
  try { void channel()?.send({ type: 'broadcast', event: 'peer', payload: { t: threadId } }); } catch { /* the 4 second refresh will catch it */ }
}
export function listenPing(onThread: (threadId: string) => void): () => void {
  channel();
  listeners.add(onThread);
  return () => { listeners.delete(onThread); };
}

// ---- administrator ----
export interface PeerAdmin { dm: boolean; group: boolean; screenShare: boolean; blocked: Array<{ id: string; name: string }>; groups: Array<{ id: string; name: string; open: boolean }> }
export interface PeerRecent { id: string; body: string; createdAt: string; kind: 'dm' | 'group'; senderName: string | null; groupName: string | null }
export const adminGet = () => rpc<PeerAdmin>('peer_admin_get');
export const adminSet = (dm: boolean | null, group: boolean | null, screen: boolean | null) => rpc<void>('peer_admin_set', { p_dm: dm, p_group: group, p_screen: screen });
export const adminBlock = (userId: string, on: boolean) => rpc<void>('peer_admin_block', { p_user: userId, p_on: on });
export const adminGroupOpen = (groupId: string, open: boolean) => rpc<void>('peer_admin_group', { p_group: groupId, p_open: open });
export const adminRecent = () => rpc<PeerRecent[] | null>('peer_admin_recent', { p_limit: 40 }).then((r) => r ?? []);
export const adminHide = (id: string) => rpc<void>('peer_admin_hide', { p_id: id });
