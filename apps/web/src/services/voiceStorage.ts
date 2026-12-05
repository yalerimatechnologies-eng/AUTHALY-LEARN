import { getSupabaseClient } from './authService';

const PREFIX = 'storage:voice/';
export const MAX_VOICE_BYTES = 50 * 1024 * 1024;
const cache = new Map<string, string>();

// Uploads a recording and returns the reference stored on the chat message.
export async function uploadVoice(folder: string, blob: Blob): Promise<string> {
  const { client } = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');
  if (blob.size > MAX_VOICE_BYTES) throw new Error('This recording is larger than 50 MB and cannot be sent.');
  const type = blob.type.split(';')[0] || 'audio/webm';
  const extension = type.split('/')[1];
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await client.storage.from('voice').upload(path, blob, { contentType: type });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return PREFIX + path;
}

// Returns a playable URL. Downloads each recording once per visit.
export async function resolveVoice(reference: string): Promise<string> {
  if (reference.startsWith('data:audio/')) return reference;
  if (!reference.startsWith(PREFIX)) throw new Error('Unsupported recording.');
  const saved = cache.get(reference);
  if (saved) return saved;
  const { client } = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.storage.from('voice').download(reference.slice(PREFIX.length));
  if (error || !data) throw new Error(`Could not load recording: ${error?.message ?? 'no data'}`);
  const url = URL.createObjectURL(data);
  cache.set(reference, url);
  return url;
}
