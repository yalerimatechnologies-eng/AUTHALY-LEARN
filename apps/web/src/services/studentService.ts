import type { SupabaseClient } from '@supabase/supabase-js';
import type { UserRole } from '@authaly/shared';
import { getSupabaseClient, fetchVerifiedRoles } from './authService';

export const TEACHER_ID = 'admin-governance-node';

export function db(): SupabaseClient {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface Learner {
  id: string;
  email: string;
  fullName: string;
  status: 'active' | 'suspended' | 'pending';
  roles: UserRole[];
}

export async function loadLearner(userId: string): Promise<Learner> {
  const [roles, res] = await Promise.all([
    fetchVerifiedRoles(db(), userId),
    db().from('profiles').select('email, full_name, status').eq('id', userId).maybeSingle(),
  ]);
  const p = check(res) as { email: string; full_name: string | null; status: Learner['status'] } | null;
  if (!p) throw new Error('Your learner profile is missing. Ask the administrator to run migration 008.');
  return { id: userId, email: p.email, fullName: p.full_name ?? '', status: p.status, roles };
}

export interface Material {
  id: string;
  title: string;
  category: string;
  sizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  hasFile: boolean;
}

export interface Quiz {
  id: string;
  title: string;
  topic: string;
  timeLimitMinutes: number;
  maxAttempts?: number;
  maxLeaves?: number;
  opensAt?: string;
  closesAt?: string;
  questions: { id: string; prompt: string; options: string[] }[];
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  priority: string;
  createdAt: string;
}

export interface Attempt {
  id: string;
  quiz_id: string;
  quiz_title: string;
  score: number;
  total: number;
  created_at: string;
}

export interface Content {
  materials: Material[];
  quizzes: Quiz[];
  announcements: Announcement[];
  attempts: Attempt[];
}

export async function loadContent(): Promise<Content> {
  const [content, attempts] = await Promise.all([
    db().rpc('learner_content'),
    db().from('quiz_attempts').select('*').order('created_at', { ascending: false }),
  ]);
  return { ...(check(content) as Omit<Content, 'attempts'>), attempts: check(attempts) as Attempt[] };
}

export async function materialFile(id: string): Promise<string> {
  const url = check(await db().rpc('material_file', { p_id: id })) as string | null;
  if (!url?.startsWith('data:')) throw new Error('This material has no downloadable file.');
  return url;
}

// The server records the start time and enforces the limit.
export async function startQuiz(quizId: string): Promise<number | null> {
  const result = check(await db().rpc('start_quiz', { p_quiz_id: quizId })) as {
    secondsLeft?: number | null;
    blocked?: string;
  };
  if (result.blocked) throw new Error(result.blocked);
  return result.secondsLeft ?? null;
}

export async function submitQuiz(quizId: string, answers: Record<string, number>) {
  return check(await db().rpc('submit_quiz', { p_quiz_id: quizId, p_answers: answers })) as {
    score: number;
    total: number;
  };
}

export async function recordQuizLeave(quizId: string, answers: Record<string, number>) {
  return check(await db().rpc('record_quiz_leave', { p_quiz_id: quizId, p_answers: answers })) as {
    ended: boolean;
    remaining?: number;
    score?: number;
    total?: number;
  };
}

export interface Message {
  id: string;
  sender_id: string;
  sender_name: string;
  recipient_id: string;
  message_type: string;
  text_content: string | null;
  media_storage_path: string | null;
  duration_seconds: number | null;
  created_at: string;
}

export async function loadMessages(limit = 60): Promise<Message[]> {
  // RLS limits rows to broadcasts and this learner's own thread.
  const res = await db().from('chat_messages').select('*').order('created_at', { ascending: false }).limit(limit);
  return (check(res) as Message[]).reverse();
}

// Counts teacher messages newer than the last time this device viewed the chat.
export async function countUnread(since: string): Promise<number> {
  const { count, error } = await db()
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('sender_id', TEACHER_ID)
    .gt('created_at', since);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function sendMessage(
  me: Learner,
  body: { text?: string; audio?: string; seconds?: number }
): Promise<void> {
  check(
    await db().from('chat_messages').insert({
      sender_id: me.id,
      sender_name: me.fullName || me.email,
      sender_role: 'client',
      recipient_id: TEACHER_ID,
      message_type: body.audio ? 'voice' : 'text',
      text_content: body.text ?? null,
      media_storage_path: body.audio ?? null,
      duration_seconds: body.seconds ?? null,
    })
  );
}

export async function updateName(userId: string, fullName: string): Promise<void> {
  check(await db().from('profiles').update({ full_name: fullName.trim() }).eq('id', userId));
}

export async function touchPresence(online: boolean): Promise<void> {
  const { error } = await db().rpc('touch_presence', { p_online: online });
  if (error) console.warn('[authaly:presence]', error.message);
}
