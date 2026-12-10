import { useEffect, useState } from 'react';
import { getSupabaseClient } from './authService';
import { isPicture, presetOf } from './avatar';

// Everyone's profile picture for chat. Pictures are asked for in one batch, kept for a few minutes, and shown as soon as they arrive.
const TTL = 5 * 60 * 1000;
const cache = new Map<string, { value: string | null; at: number }>();
const waiting = new Set<string>();
const listeners = new Set<() => void>();
let timer = 0;

async function flush(): Promise<void> {
  timer = 0;
  const ids = [...waiting].slice(0, 100);
  ids.forEach((i) => waiting.delete(i));
  if (ids.length === 0) return;
  const { client } = getSupabaseClient();
  const now = Date.now();
  try {
    const { data, error } = client ? await client.rpc('chat_avatars', { p_ids: ids }) : { data: null, error: new Error('offline') };
    if (error) throw error;
    const got = new Map<string, string>();
    for (const r of (data ?? []) as Array<{ id: string; avatar_url: string }>) if (presetOf(r.avatar_url) || isPicture(r.avatar_url)) got.set(r.id, r.avatar_url);
    ids.forEach((i) => cache.set(i, { value: got.get(i) ?? null, at: now }));
  } catch {
    // Not available (for example the update has not been run). Try again later and show initials meanwhile.
    ids.forEach((i) => cache.set(i, { value: cache.get(i)?.value ?? null, at: now - TTL + 30000 }));
  }
  listeners.forEach((l) => l());
  if (waiting.size) timer = window.setTimeout(() => void flush(), 50);
}

export function wantAvatar(id: string): string | null {
  const hit = cache.get(id);
  if (!hit || Date.now() - hit.at > TTL) {
    if (!waiting.has(id)) { waiting.add(id); if (!timer) timer = window.setTimeout(() => void flush(), 30); }
  }
  return hit?.value ?? null;
}
/** After someone changes their own picture, show it everywhere on this phone straight away. */
export function setKnownAvatar(id: string, value: string | null): void { cache.set(id, { value, at: Date.now() }); listeners.forEach((l) => l()); }

export function useAvatarOf(id: string | null | undefined): string | null {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return id ? wantAvatar(id) : null;
}
