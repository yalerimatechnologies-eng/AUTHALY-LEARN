import { getSupabaseClient } from './authService';
import type { RecordedVoiceNote } from './voiceNoteService';

export interface Ayah { text: string; numberInSurah: number; page: number; juz: number }
export interface Surah { number: number; name: string; englishName: string; ayahs: Ayah[] }
export interface Recitation {
  id: string;
  student_id: string;
  student_name: string;
  teacher_id: string;
  page: number;
  audio_path: string;
  duration_seconds: number;
  feedback: string | null;
  created_at: string;
}

export const PAGES = 604;
const CACHE = 'authaly-quran-v1';
const LOCAL = '/quran/uthmani.json';
// Verified Uthmani text; used if the copy hosted with the app is missing.
const REMOTE = 'https://api.alquran.cloud/v1/quran/quran-uthmani';

let memory: Surah[] | null = null;

function parse(body: string): Surah[] | null {
  try {
    const surahs = (JSON.parse(body) as { data?: { surahs?: Surah[] } }).data?.surahs;
    const complete = surahs?.length === 114 && surahs.reduce((n, s) => n + s.ayahs.length, 0) === 6236;
    return complete ? (surahs as Surah[]) : null;
  } catch {
    return null;
  }
}

async function store(): Promise<Cache | null> {
  try { return await caches.open(CACHE); } catch { return null; }
}

/** Returns the saved copy, or null if it has not been downloaded on this device. */
export async function savedQuran(): Promise<Surah[] | null> {
  if (memory) return memory;
  const hit = await (await store())?.match(LOCAL);
  memory = hit ? parse(await hit.text()) : null;
  return memory;
}

/** Downloads once. Only a complete text (114 surahs, 6236 verses) is kept. */
export async function downloadQuran(): Promise<Surah[]> {
  for (const url of [LOCAL, REMOTE]) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const body = await response.text();
      const surahs = parse(body);
      if (!surahs) continue;
      await (await store())?.put(LOCAL, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
      memory = surahs;
      return surahs;
    } catch (e) {
      console.warn('[authaly:quran_download]', url, e);
    }
  }
  throw new Error('The download did not finish. Check your internet and try again.');
}

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

export async function listTeachers(): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await db().rpc('quran_teachers');
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; name: string }>;
}

export async function listRecitations(): Promise<Recitation[]> {
  const { data, error } = await db()
    .from('recitations')
    .select('id, student_id, student_name, teacher_id, page, audio_path, duration_seconds, feedback, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as Recitation[];
}

export async function sendRecitation(userId: string, teacherId: string, page: number, note: RecordedVoiceNote): Promise<void> {
  const base = note.mimeType.split(';')[0];
  const type = ['audio/webm', 'audio/ogg', 'audio/mp4'].includes(base) ? base : 'audio/webm';
  const path = `${userId}/recitation-${Date.now()}.${type === 'audio/mp4' ? 'm4a' : type.split('/')[1]}`;
  const files = db().storage.from('voice-notes');
  const upload = await files.upload(path, new Blob([note.blob], { type }), { contentType: type });
  if (upload.error) throw new Error(upload.error.message);
  const { error } = await db()
    .from('recitations')
    .insert({ teacher_id: teacherId, page, audio_path: path, duration_seconds: note.durationSeconds });
  if (error) {
    await files.remove([path]);
    throw new Error(error.message);
  }
}

export async function recitationUrl(path: string): Promise<string> {
  const { data, error } = await db().storage.from('voice-notes').createSignedUrl(path, 3600);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the recording.');
  return data.signedUrl;
}

export async function sendFeedback(id: string, feedback: string): Promise<void> {
  const { error } = await db()
    .from('recitations')
    .update({ feedback, reviewed_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteRecitation(item: Recitation): Promise<void> {
  const { error } = await db().from('recitations').delete().eq('id', item.id);
  if (error) throw new Error(error.message);
  const removed = await db().storage.from('voice-notes').remove([item.audio_path]);
  if (removed.error) console.warn('[authaly:recitation_file]', removed.error.message);
}
