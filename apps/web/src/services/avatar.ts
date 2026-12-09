import { getSupabaseClient } from './authService';

// A profile picture: one of the built-in avatars, or the person's own photo shrunk to a small square.
export const PRESETS: Array<{ id: string; face: string; from: string; to: string }> = [
  { id: 'preset:1', face: '🌙', from: '#6366f1', to: '#22d3ee' }, { id: 'preset:2', face: '📖', from: '#10b981', to: '#a3e635' },
  { id: 'preset:3', face: '🕌', from: '#f59e0b', to: '#f43f5e' }, { id: 'preset:4', face: '⭐', from: '#8b5cf6', to: '#ec4899' },
  { id: 'preset:5', face: '🌿', from: '#14b8a6', to: '#3b82f6' }, { id: 'preset:6', face: '🕋', from: '#0f172a', to: '#64748b' },
  { id: 'preset:7', face: '🎓', from: '#0ea5e9', to: '#6366f1' }, { id: 'preset:8', face: '🌸', from: '#fb7185', to: '#fbbf24' },
];
const MAX_CHARS = 30000;

export const presetOf = (value?: string | null) => PRESETS.find((p) => p.id === value);
export const isPicture = (value?: string | null): value is string => Boolean(value && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= MAX_CHARS);

/** Turns a chosen photo into a 160 px square JPEG small enough to keep with the profile. */
export async function pictureFrom(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new Error('Use a PNG, JPG or WebP picture.');
  if (file.size > 8 * 1024 * 1024) throw new Error('That picture is too large. Choose one under 8 MB.');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be opened.'); });
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This phone cannot prepare the picture.');
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= MAX_CHARS) return url;
  }
  throw new Error('That picture is too detailed. Try another.');
}

export async function loadAvatar(userId: string): Promise<string | null> {
  const { client } = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.from('profiles').select('avatar_url').eq('id', userId).maybeSingle();
  const v = (data as { avatar_url?: string } | null)?.avatar_url ?? null;
  return v && (presetOf(v) || isPicture(v)) ? v : null;
}

export async function saveAvatar(userId: string, value: string | null): Promise<void> {
  if (value && !presetOf(value) && !isPicture(value)) throw new Error('That picture is not valid.');
  const { client } = getSupabaseClient();
  if (!client) throw new Error('Not connected.');
  const { error } = await client.from('profiles').update({ avatar_url: value ?? '' }).eq('id', userId);
  if (error) throw new Error(error.message);
}
