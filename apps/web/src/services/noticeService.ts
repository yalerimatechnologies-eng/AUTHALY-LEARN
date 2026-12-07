import { getSupabaseClient } from './authService';

export interface Maintenance { on: boolean; title: string; reason: string; backAt: string }
export type Audience = 'student' | 'teacher' | 'admin';
export interface Post { id: string; title: string; body: string; kind: string; filePath: string | null; fileName: string | null; fileType: string | null; at: string }
export interface OwnerPost extends Post { audiences: Audience[]; status: 'live' | 'withdrawn'; expiresAt: string | null }

const CHANNEL = 'authaly-live-notices';
export const FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
export const MAX_FILE = 10 * 1024 * 1024;

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}
async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(/does not exist|schema cache|Could not find/i.test(error.message) ? 'The posts and maintenance database file has not been run yet.' : error.message);
  return data as T;
}

/** null means "could not find out". The app then stays open so one bad network never locks everybody out. */
export async function maintenanceStatus(): Promise<Maintenance | null> {
  try { return await call<Maintenance>('maintenance_status'); } catch { return null; }
}
export const myBroadcasts = () => call<Post[]>('my_broadcasts');
export const ownerBroadcastList = () => call<OwnerPost[]>('owner_broadcast_list');
export const ownerBroadcastWithdraw = (id: string) => call<void>('owner_broadcast_withdraw', { p_id: id });
export const ownerMaintenanceSave = (m: Maintenance) => call<void>('owner_maintenance_save', { p_on: m.on, p_title: m.title, p_reason: m.reason, p_back_at: m.backAt });
export const ownerBroadcastCreate = (p: { title: string; body: string; kind: string; audiences: Audience[]; file: { path: string; name: string; type: string } | null; expires: string | null }) =>
  call<string>('owner_broadcast_create', { p_title: p.title, p_body: p.body, p_kind: p.kind, p_audiences: p.audiences, p_path: p.file?.path ?? null, p_name: p.file?.name ?? null, p_type: p.file?.type ?? null, p_expires: p.expires });

export async function uploadPostFile(file: File): Promise<{ path: string; name: string; type: string }> {
  if (!FILE_TYPES.includes(file.type)) throw new Error('Only PNG, JPG, WebP, GIF pictures and PDF files are allowed.');
  if (file.size > MAX_FILE) throw new Error('The file is bigger than 10 MB.');
  const safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'file';
  const path = `${crypto.randomUUID()}/${safe}`;
  const { error } = await db().storage.from('broadcasts').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return { path, name: file.name.slice(0, 120), type: file.type };
}
export async function postFileUrl(path: string): Promise<string | null> {
  try { const { data, error } = await db().storage.from('broadcasts').createSignedUrl(path, 3600); return error ? null : data.signedUrl; } catch { return null; }
}

// A small "something changed" signal. It carries no content: each phone then asks the database, which checks who may see what.
export function listenLive(cb: (event: 'broadcast' | 'maintenance') => void): () => void {
  try {
    const client = db();
    const ch = client.channel(CHANNEL);
    ch.on('broadcast', { event: 'broadcast' }, () => cb('broadcast')).on('broadcast', { event: 'maintenance' }, () => cb('maintenance')).subscribe();
    return () => { void client.removeChannel(ch); };
  } catch { return () => undefined; }
}
export function pingLive(event: 'broadcast' | 'maintenance'): void {
  try {
    const client = db();
    const ch = client.channel(CHANNEL);
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') void ch.send({ type: 'broadcast', event, payload: {} }).then(() => setTimeout(() => void client.removeChannel(ch), 1500), () => undefined);
    });
  } catch { /* the 60 second check still catches up */ }
}
