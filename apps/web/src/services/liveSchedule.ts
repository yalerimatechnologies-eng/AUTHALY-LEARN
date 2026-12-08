// Scheduled live classes, and students asking their teacher for a class time. Everything goes through database
// functions that check who is asking (file 026), so a student can never plan or start a class by themselves.
import { getSupabaseClient } from './authService';

export type ClassMode = 'audio' | 'video';
export interface ScheduledClass { id: string; title: string; note: string; startsAt: string; mode: ClassMode; private: boolean; mine: boolean; forName?: string | null; requestId?: string | null }
export interface MyRequest { id: string; wantedAt: string; mode: ClassMode; note: string; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; reply: string; startsAt?: string | null; createdAt: string }
export interface StudentRequest { id: string; studentId: string; studentName: string; wantedAt: string; mode: ClassMode; note: string; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; reply: string; createdAt: string }
export interface DueClass { due: boolean; live: boolean; id?: string; title?: string; mode?: ClassMode; onlyUser?: string | null; startsAt?: string }

const FILE_HINT = 'The class-schedule database file (026) has not been run yet. Run it in Supabase, then try again.';

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(/does not exist|schema cache|Could not find/i.test(error.message) ? FILE_HINT : error.message);
  return data as T;
}

export const listScheduled = () => call<ScheduledClass[]>('live_schedule_list').then((d) => (Array.isArray(d) ? d : []));
export const createScheduled = (title: string, startsAt: string, mode: ClassMode, note: string) =>
  call<string>('live_schedule_create', { p_title: title, p_starts_at: startsAt, p_mode: mode, p_note: note, p_only_user: null });
export const cancelScheduled = (id: string) => call<boolean>('live_schedule_cancel', { p_id: id });
export const dueClass = () => call<DueClass>('live_schedule_due');
export const markStarted = (id: string) => call<boolean>('live_schedule_started', { p_id: id });

export const askForClass = (wantedAt: string, mode: ClassMode, note: string) => call<string>('live_request_create', { p_wanted_at: wantedAt, p_mode: mode, p_note: note });
export const myRequests = () => call<MyRequest[]>('live_request_mine').then((d) => (Array.isArray(d) ? d : []));
export const cancelRequest = (id: string) => call<boolean>('live_request_cancel', { p_id: id });

export const studentRequests = () => call<StudentRequest[]>('live_request_list').then((d) => (Array.isArray(d) ? d : []));
export const decideRequest = (id: string, accept: boolean, startsAt: string | null, reply: string, everyone: boolean) =>
  call<{ ok: boolean }>('live_request_decide', { p_id: id, p_accept: accept, p_starts_at: startsAt, p_reply: reply, p_everyone: everyone });

/** For a date box: the local time as the box wants it (YYYY-MM-DDTHH:MM). */
export function toInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** From a date box to the exact moment the server stores. Returns null when the box is empty or not a date. */
export function fromInputValue(v: string): string | null {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}
export const whenText = (iso: string): string => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function inText(iso: string, now = Date.now()): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return 'now';
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `in ${h} h ${mins % 60} min`;
  const d = Math.floor(h / 24);
  return `in ${d} day${d === 1 ? '' : 's'}`;
}
