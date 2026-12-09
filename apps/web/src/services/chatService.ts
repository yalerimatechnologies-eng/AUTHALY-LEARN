import { FILE_BUCKET, cleanName, fileProblem, mimeOf, shrinkImage, storageName } from './chatFiles';
import { showAlert } from './alerts';
import { getSupabaseClient } from './authService';
import { networkLevel } from './network';
import { voiceNoteRecorder, describeMicError, type RecordedVoiceNote } from './voiceNoteService';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

export type ChatMessageType = 'text' | 'voice' | 'file';
export type MessageStatus = 'sending' | 'sent' | 'failed';
export type ConnectionState = 'connecting' | 'online' | 'offline';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'super_admin' | 'client';
  recipientId: string; // 'ALL_CLIENTS' or a student's auth user id (admin) / admin node id (student)
  threadId: string; // 'ALL_CLIENTS' or the student's auth user id
  messageType: ChatMessageType;
  textContent?: string;
  audioUrl?: string; // playable URL (signed Storage URL, local blob, or legacy data URL)
  mediaPath?: string; // Storage object path inside the private voice-notes bucket
  durationSeconds?: number;
  mediaName?: string;
  mediaMime?: string;
  mediaBytes?: number;
  fileUrl?: string; // signed link or a local copy for a file or photo
  createdAt: string;
  status: MessageStatus;
  failureReason?: string;
  readAt?: string;
  replyToId?: string;
}

export interface ChatEngineState {
  isChatEnabled: boolean;
  messages: ChatMessage[];
  typingUsers: Record<string, boolean>;
  isRecordingVoice: boolean;
  isRecordingPaused?: boolean;
  recordingUsers?: Record<string, boolean>;
  connection?: ConnectionState;
  unreadByThread?: Record<string, number>;
  hasMoreByThread?: Record<string, boolean>;
  lastError?: string | null;
}

interface ChatMessageRow {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role: 'super_admin' | 'client';
  recipient_id: string;
  thread_id: string | null;
  message_type: string;
  text_content: string | null;
  media_storage_path: string | null;
  duration_seconds: number | null;
  media_name?: string | null;
  media_mime?: string | null;
  media_bytes?: number | null;
  created_at: string;
  read_at: string | null;
  reply_to_id: string | null;
  deleted_at: string | null;
}

interface PendingVoice {
  note: RecordedVoiceNote;
  path: string;
}

type ChatListener = (state: ChatEngineState) => void;

export const CHAT_ADMIN_ID = 'admin-governance-node';
export const CHAT_ADMIN_NAME = 'Super Administrator';
export const ALL_CLIENTS_ID = 'ALL_CLIENTS';
export const ALL_CLIENTS_LABEL = 'All Clients (Global Broadcast)';

const COLUMNS =
  'id,sender_id,sender_name,sender_role,recipient_id,thread_id,message_type,text_content,media_storage_path,duration_seconds,media_name,media_mime,media_bytes,created_at,read_at,reply_to_id,deleted_at';
const PAGE_SIZE = 50;
const ADMIN_RECENT_LIMIT = 100;
const MAX_VOICE_BYTES = 15 * 1024 * 1024;
const MAX_TEXT = 4000;
const VOICE_BUCKET = 'voice-notes';
const SIGNED_URL_SECONDS = 6 * 60 * 60;
const DRAFTS_STORAGE_KEY = 'authaly.chat.drafts.v3';
const ACTIVE_RECIPIENT_STORAGE_KEY = 'authaly.chat.activeRecipient.v3';
const TYPING_CHANNEL = 'authaly-chat-typing';
const PING_CHANNEL = 'authaly-chat-ping';

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function friendlyDbError(err: { code?: string; message?: string }): string {
  if (err.code === '42501' || err.code === '22023' || err.code === '28000') {
    return err.message || 'You are not allowed to send this message.';
  }
  if (/failed to fetch|network|timeout/i.test(err.message ?? '')) {
    return 'Network error. The message was not delivered; tap retry.';
  }
  return 'The message could not be delivered. Tap retry.';
}

class ChatService {
  private state: ChatEngineState = {
    isChatEnabled: true,
    messages: [],
    typingUsers: {},
    isRecordingVoice: false,
    isRecordingPaused: false,
    recordingUsers: {},
    connection: 'connecting',
    unreadByThread: {},
    hasMoreByThread: {},
    lastError: null,
  };

  private listeners: Set<ChatListener> = new Set();
  private supabase: SupabaseClient | null = null;
  private identity: { uid: string; isAdmin: boolean } | null = null;
  private connecting: Promise<void> | null = null;
  private msgChannel: RealtimeChannel | null = null;
  private typingChannel: RealtimeChannel | null = null;
  private pingChannel: RealtimeChannel | null = null;
  private pollTimer = 0;
  private subscribedOnce = false;
  private loadedThreads: Set<string> = new Set();
  private pendingVoice: Map<string, PendingVoice> = new Map();
  private audioUrlCache: Map<string, string> = new Map();
  private audioInflight: Set<string> = new Set();
  private fileUrlCache: Map<string, string> = new Map();
  private fileInflight: Set<string> = new Set();
  private pendingFiles: Map<string, { file: File; path: string; mime: string }> = new Map();
  private localBlobUrls: Set<string> = new Set();
  private typingTimeouts: Record<string, number> = {};
  private recordingTimeouts: Record<string, number> = {};
  private lastTypingSentAt = 0;
  private recordingPing: number | null = null;
  private unreadTimer: number | null = null;
  private listenersBound = false;

  // ---------- small local helpers (drafts / active conversation only) ----------
  public getDraft(recipientId: string): string {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      return typeof map[recipientId] === 'string' ? map[recipientId] : '';
    } catch {
      return '';
    }
  }

  public setDraft(recipientId: string, text: string): void {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      if (text.length === 0) delete map[recipientId];
      else map[recipientId] = text;
      localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // storage unavailable: drafts are a convenience only
    }
  }

  public getActiveRecipient(): string {
    try {
      return localStorage.getItem(ACTIVE_RECIPIENT_STORAGE_KEY) || ALL_CLIENTS_ID;
    } catch {
      return ALL_CLIENTS_ID;
    }
  }

  public setActiveRecipient(recipientId: string): void {
    try {
      localStorage.setItem(ACTIVE_RECIPIENT_STORAGE_KEY, recipientId);
    } catch {
      // ignore
    }
    if (this.identity?.isAdmin) {
      void this.loadThread(recipientId);
      void this.markThreadRead(recipientId);
    }
  }

  // ---------- state plumbing ----------
  public subscribe(listener: ChatListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private snapshot(): ChatEngineState {
    return {
      ...this.state,
      messages: [...this.state.messages],
      typingUsers: { ...this.state.typingUsers },
      recordingUsers: { ...(this.state.recordingUsers ?? {}) },
      unreadByThread: { ...(this.state.unreadByThread ?? {}) },
      hasMoreByThread: { ...(this.state.hasMoreByThread ?? {}) },
    };
  }

  private notify(): void {
    const snap = this.snapshot();
    this.listeners.forEach((l) => l(snap));
  }

  private setError(message: string | null): void {
    this.state.lastError = message;
    this.notify();
  }

  public clearError(): void {
    this.setError(null);
  }

  private setConnection(c: ConnectionState): void {
    if (this.state.connection === c) return;
    this.state.connection = c;
    this.notify();
  }

  public getIdentity(): { uid: string; isAdmin: boolean } | null {
    return this.identity;
  }

  // ---------- mapping / merging ----------
  private mapRow(row: ChatMessageRow): ChatMessage {
    const path = row.media_storage_path ?? undefined;
    const legacy = path !== undefined && (path.startsWith('data:') || path.startsWith('storage:'));
    return {
      id: row.id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      senderRole: row.sender_role,
      recipientId: row.recipient_id,
      threadId: row.thread_id ?? (row.recipient_id === ALL_CLIENTS_ID ? ALL_CLIENTS_ID : row.sender_id),
      messageType: row.message_type === 'voice' ? 'voice' : row.message_type === 'file' ? 'file' : 'text',
      textContent: row.text_content ?? undefined,
      mediaPath: legacy ? undefined : path,
      audioUrl: row.message_type === 'file' ? undefined : legacy ? path : path ? this.audioUrlCache.get(path) : undefined,
      mediaName: row.media_name ?? undefined,
      mediaMime: row.media_mime ?? undefined,
      mediaBytes: row.media_bytes ?? undefined,
      fileUrl: row.message_type === 'file' && path ? this.fileUrlCache.get(path) : undefined,
      durationSeconds: row.duration_seconds ?? undefined,
      createdAt: row.created_at,
      status: 'sent',
      readAt: row.read_at ?? undefined,
      replyToId: row.reply_to_id ?? undefined,
    };
  }

  private mergeMessages(incoming: ChatMessage[]): void {
    const byId = new Map<string, ChatMessage>();
    for (const m of this.state.messages) byId.set(m.id, m);
    for (const m of incoming) {
      const existing = byId.get(m.id);
      byId.set(m.id, { ...existing, ...m, audioUrl: m.audioUrl || existing?.audioUrl, fileUrl: m.fileUrl || existing?.fileUrl });
    }
    this.state.messages = Array.from(byId.values()).sort((a, b) => {
      const d = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return d !== 0 ? d : a.id.localeCompare(b.id);
    });
    this.notify();
    for (const m of incoming) {
      if (m.messageType === 'voice' && m.mediaPath && !byId.get(m.id)?.audioUrl) {
        void this.resolveAudioUrl(m.id, m.mediaPath);
      }
      if (m.messageType === 'file' && m.mediaPath && !byId.get(m.id)?.fileUrl) void this.resolveFileUrl(m.mediaPath);
    }
  }

  private removeMessage(id: string): void {
    this.state.messages = this.state.messages.filter((m) => m.id !== id);
    this.notify();
  }

  private patchMessage(id: string, patch: Partial<ChatMessage>): void {
    this.state.messages = this.state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
    this.notify();
  }

  private async resolveFileUrl(path: string): Promise<void> {
    const c = this.supabase;
    if (!c || this.fileUrlCache.has(path) || this.fileInflight.has(path)) return;
    this.fileInflight.add(path);
    try {
      const { data, error } = await c.storage.from(FILE_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
      if (error || !data) { console.warn('[authaly:file_url]', error?.message); return; }
      this.fileUrlCache.set(path, data.signedUrl);
      this.state.messages = this.state.messages.map((m) => (m.mediaPath === path ? { ...m, fileUrl: data.signedUrl } : m));
      this.notify();
    } finally { this.fileInflight.delete(path); }
  }

  private async resolveAudioUrl(messageId: string, path: string): Promise<void> {
    const c = this.supabase;
    if (!c) return;
    const cached = this.audioUrlCache.get(path);
    if (cached) {
      this.patchMessage(messageId, { audioUrl: cached });
      return;
    }
    if (this.audioInflight.has(path)) return;
    this.audioInflight.add(path);
    try {
      const { data, error } = await c.storage.from(VOICE_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
      if (error || !data) {
        console.warn('[authaly:voice_url]', error?.message);
        return;
      }
      this.audioUrlCache.set(path, data.signedUrl);
      this.state.messages = this.state.messages.map((m) =>
        m.mediaPath === path ? { ...m, audioUrl: data.signedUrl } : m
      );
      this.notify();
    } finally {
      this.audioInflight.delete(path);
    }
  }

  // ---------- connection lifecycle ----------
  public connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    const attempt = this.doConnect()
      .catch((e: unknown) => {
        console.warn('[authaly:chat_connect]', e);
        this.setConnection('offline');
      })
      .then(() => {
        // A failed attempt must not block a later retry.
        if (!this.identity || !this.msgChannel) this.connecting = null;
      });
    this.connecting = attempt;
    return attempt;
  }

  private async doConnect(): Promise<void> {
    const { client, configError } = getSupabaseClient();
    if (!client) {
      this.setError(configError ?? 'Chat is not configured.');
      this.setConnection('offline');
      return;
    }
    this.supabase = client;

    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData.user) {
      this.setError('Please sign in to use chat.');
      this.setConnection('offline');
      return;
    }
    const uid = userData.user.id;
    const { data: roleRows, error: roleErr } = await client.from('user_roles').select('role').eq('user_id', uid);
    if (roleErr) {
      this.setError('Could not verify your role. Check your connection and retry.');
      this.setConnection('offline');
      return;
    }
    const isAdmin = ((roleRows ?? []) as Array<{ role: string }>).some((r) => r.role === 'super_admin');
    this.identity = { uid, isAdmin };

    const { data: settings } = await client.from('chat_settings').select('is_enabled').eq('id', 1).maybeSingle();
    if (settings && typeof (settings as { is_enabled?: boolean }).is_enabled === 'boolean') {
      this.state.isChatEnabled = (settings as { is_enabled: boolean }).is_enabled;
    }

    if (isAdmin) {
      const rows = await this.queryMessages(null, { limit: ADMIN_RECENT_LIMIT });
      this.mergeMessages(rows);
    } else {
      const rows = await this.queryMessages([uid, ALL_CLIENTS_ID], { limit: PAGE_SIZE });
      this.mergeMessages(rows);
      this.state.hasMoreByThread = { ...this.state.hasMoreByThread, [uid]: rows.length >= PAGE_SIZE };
      this.loadedThreads.add(uid);
    }

    this.openChannels(client);
    this.bindWindowListeners();
    await this.refreshUnread();
    this.notify();
  }

  private openChannels(client: SupabaseClient): void {
    if (this.msgChannel || !this.identity) return;
    const me = this.identity;

    const channel = client
      .channel(`chat-db:${me.uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
        const row = payload.new as ChatMessageRow;
        if (!row || row.deleted_at) return;
        const incoming = this.mapRow(row);
        this.mergeMessages([incoming]);
        this.scheduleUnreadRefresh();
        if (incoming.senderId !== me.uid) showAlert(incoming.senderName, incoming.messageType === 'text' ? incoming.textContent ?? 'New message' : incoming.messageType === 'file' ? (incoming.mediaMime?.startsWith('image/') ? 'Photo' : incoming.mediaName ?? 'File') : 'Voice message', `chat-${incoming.threadId}`);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, (payload) => {
        const row = payload.new as ChatMessageRow;
        if (!row) return;
        if (row.deleted_at) this.removeMessage(row.id);
        else this.mergeMessages([this.mapRow(row)]);
        this.scheduleUnreadRefresh();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (payload) => {
        const id = (payload.old as { id?: string }).id;
        if (id) this.removeMessage(id);
        this.scheduleUnreadRefresh();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_settings' }, (payload) => {
        const row = payload.new as { is_enabled?: boolean };
        if (typeof row.is_enabled === 'boolean') {
          this.state.isChatEnabled = row.is_enabled;
          this.notify();
        }
      });

    channel.subscribe((status) => {
      if (this.msgChannel !== channel) return;
      if (status === 'SUBSCRIBED') {
        this.setConnection('online');
        if (this.subscribedOnce) void this.gapFill();
        this.subscribedOnce = true;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        this.setConnection('offline');
      }
    });
    this.msgChannel = channel;

    const typing = client.channel(TYPING_CHANNEL, { config: { broadcast: { self: false } } });
    typing
      .on('broadcast', { event: 'typing-signal' }, ({ payload }) => {
        const p = payload as { userId?: string; threadId?: string } | null;
        if (!p || typeof p.userId !== 'string' || !this.shouldShowSignal(p.userId, p.threadId)) return;
        this.state.typingUsers[p.userId] = true;
        this.notify();
        window.clearTimeout(this.typingTimeouts[p.userId]);
        this.typingTimeouts[p.userId] = window.setTimeout(() => {
          delete this.state.typingUsers[p.userId as string];
          this.notify();
        }, 3000);
      })
      .on('broadcast', { event: 'recording-signal' }, ({ payload }) => {
        const p = payload as { userId?: string; threadId?: string; active?: boolean } | null;
        if (!p || typeof p.userId !== 'string' || !this.shouldShowSignal(p.userId, p.threadId)) return;
        const rec = (this.state.recordingUsers = this.state.recordingUsers ?? {});
        window.clearTimeout(this.recordingTimeouts[p.userId]);
        if (p.active) {
          rec[p.userId] = true;
          this.recordingTimeouts[p.userId] = window.setTimeout(() => {
            delete rec[p.userId as string];
            this.notify();
          }, 6000);
        } else {
          delete rec[p.userId];
        }
        this.notify();
      })
      .subscribe();
    this.typingChannel = typing;

    // Fast path. The sender announces the new message's id the moment it is saved. The announcement carries no content,
    // so nobody can fake a message with it: the receiver reads the real row, which the database only returns if allowed.
    const ping = client.channel(PING_CHANNEL, { config: { broadcast: { self: false } } });
    ping.on('broadcast', { event: 'new' }, ({ payload }) => {
      const p = payload as { id?: string; thread?: string } | null;
      if (!p || typeof p.id !== 'string' || typeof p.thread !== 'string') return;
      if (!me.isAdmin && p.thread !== me.uid && p.thread !== ALL_CLIENTS_ID) return;
      if (this.state.messages.some((m) => m.id === p.id && m.status === 'sent')) return;
      void this.pullOne(p.id);
    }).subscribe();
    this.pingChannel = ping;
    // If the live connection is down or silent, ask the server directly every few seconds while the app is on screen.
    window.clearInterval(this.pollTimer);
    this.pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && this.state.connection !== 'online') void this.gapFill();
    }, 4000);
  }

  private async pullOne(id: string): Promise<void> {
    const c = this.supabase;
    const me = this.identity;
    if (!c || !me) return;
    const { data } = await c.from('chat_messages').select(COLUMNS).eq('id', id).is('deleted_at', null).maybeSingle();
    if (!data) return;
    const incoming = this.mapRow(data as unknown as ChatMessageRow);
    const fresh = !this.state.messages.some((m) => m.id === incoming.id);
    this.mergeMessages([incoming]);
    this.scheduleUnreadRefresh();
    if (fresh && incoming.senderId !== me.uid) showAlert(incoming.senderName, incoming.messageType === 'text' ? incoming.textContent ?? 'New message' : incoming.messageType === 'file' ? (incoming.mediaMime?.startsWith('image/') ? 'Photo' : incoming.mediaName ?? 'File') : 'Voice message', `chat-${incoming.threadId}`);
  }

  /** Typing/recording signals contain no message content. Only relevant ones are surfaced. */
  private shouldShowSignal(userId: string, threadId: string | undefined): boolean {
    const me = this.identity;
    if (!me) return false;
    if (me.isAdmin) return userId !== CHAT_ADMIN_ID;
    return userId === CHAT_ADMIN_ID && (threadId === me.uid || threadId === ALL_CLIENTS_ID);
  }

  private bindWindowListeners(): void {
    if (this.listenersBound) return;
    this.listenersBound = true;
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
  }

  private onOnline = (): void => {
    this.setConnection('connecting');
    void this.gapFill();
    void this.retryAllFailed();
  };

  private onOffline = (): void => {
    this.setConnection('offline');
  };

  public reset(): void {
    const c = this.supabase;
    if (c) {
      if (this.msgChannel) void c.removeChannel(this.msgChannel);
      if (this.typingChannel) void c.removeChannel(this.typingChannel);
      if (this.pingChannel) void c.removeChannel(this.pingChannel);
      window.clearInterval(this.pollTimer);
    }
    this.msgChannel = null;
    this.typingChannel = null;
    this.pingChannel = null;
    if (this.listenersBound) {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
      this.listenersBound = false;
    }
    voiceNoteRecorder.cancel();
    this.stopRecordingPing();
    if (this.unreadTimer !== null) window.clearTimeout(this.unreadTimer);
    this.unreadTimer = null;
    Object.values(this.typingTimeouts).forEach((t) => window.clearTimeout(t));
    Object.values(this.recordingTimeouts).forEach((t) => window.clearTimeout(t));
    this.typingTimeouts = {};
    this.recordingTimeouts = {};
    this.localBlobUrls.forEach((u) => URL.revokeObjectURL(u));
    this.localBlobUrls.clear();
    this.pendingVoice.clear();
    this.audioUrlCache.clear();
    this.fileUrlCache.clear();
    this.pendingFiles.clear();
    this.loadedThreads.clear();
    this.subscribedOnce = false;
    this.identity = null;
    this.supabase = null;
    this.connecting = null;
    try {
      localStorage.removeItem(DRAFTS_STORAGE_KEY);
      localStorage.removeItem(ACTIVE_RECIPIENT_STORAGE_KEY);
    } catch {
      // ignore
    }
    this.state = {
      isChatEnabled: true,
      messages: [],
      typingUsers: {},
      isRecordingVoice: false,
      isRecordingPaused: false,
      recordingUsers: {},
      connection: 'connecting',
      unreadByThread: {},
      hasMoreByThread: {},
      lastError: null,
    };
    this.notify();
  }

  // ---------- reading ----------
  private async queryMessages(
    threadIds: string[] | null,
    opts: { before?: string; after?: string; limit?: number }
  ): Promise<ChatMessage[]> {
    const c = this.supabase;
    if (!c) return [];
    const limit = opts.limit ?? PAGE_SIZE;
    let q = c
      .from('chat_messages')
      .select(COLUMNS)
      .is('deleted_at', null)
      .order('created_at', { ascending: opts.after ? true : false })
      .limit(limit);
    if (threadIds) q = q.in('thread_id', threadIds);
    if (opts.before) q = q.lt('created_at', opts.before);
    if (opts.after) q = q.gt('created_at', opts.after);
    const { data, error } = await q;
    if (error) {
      console.warn('[authaly:chat_query]', error.code, error.message);
      this.setError('Could not load messages. Check your connection and retry.');
      return [];
    }
    return ((data ?? []) as unknown as ChatMessageRow[]).map((r) => this.mapRow(r));
  }

  /** Admin: load the newest page for one conversation (once per session). */
  public async loadThread(threadId: string): Promise<void> {
    if (!this.identity?.isAdmin || this.loadedThreads.has(threadId)) return;
    this.loadedThreads.add(threadId);
    const rows = await this.queryMessages([threadId], { limit: PAGE_SIZE });
    if (rows.length === 0 && this.state.lastError) {
      this.loadedThreads.delete(threadId); // failed; allow retry
      return;
    }
    this.state.hasMoreByThread = { ...this.state.hasMoreByThread, [threadId]: rows.length >= PAGE_SIZE };
    this.mergeMessages(rows);
  }

  /** Load the next older page of a conversation. */
  public async loadOlder(threadId: string): Promise<void> {
    const me = this.identity;
    if (!me) return;
    const ids = me.isAdmin ? [threadId] : [me.uid, ALL_CLIENTS_ID];
    const sent = this.state.messages.filter((m) => m.status === 'sent' && ids.includes(m.threadId));
    if (sent.length === 0) return;
    const rows = await this.queryMessages(ids, { before: sent[0].createdAt, limit: PAGE_SIZE });
    this.state.hasMoreByThread = { ...this.state.hasMoreByThread, [threadId]: rows.length >= PAGE_SIZE };
    this.mergeMessages(rows);
  }

  /** Student sign-in: fetch the whole conversation up front (bounded to keep data use sane). */
  public async loadAllHistory(): Promise<void> {
    await this.connect();
    const me = this.identity;
    if (!me || me.isAdmin) return;
    // On a weak network open with the newest messages; older ones stay one tap away.
    if (networkLevel() === 'slow') return;
    for (let page = 0; page < 40 && this.state.hasMoreByThread?.[me.uid]; page += 1) {
      const before = this.state.messages.length;
      await this.loadOlder(me.uid);
      if (this.state.messages.length === before) break;
    }
  }

  private async gapFill(): Promise<void> {
    const me = this.identity;
    if (!me) return;
    const sent = this.state.messages.filter((m) => m.status === 'sent');
    const last = sent.length > 0 ? sent[sent.length - 1].createdAt : undefined;
    const ids = me.isAdmin ? null : [me.uid, ALL_CLIENTS_ID];
    const rows = await this.queryMessages(ids, last ? { after: last, limit: 200 } : { limit: PAGE_SIZE });
    if (rows.length > 0) this.mergeMessages(rows);
    this.scheduleUnreadRefresh();
  }

  public async searchMessages(threadId: string, term: string): Promise<ChatMessage[]> {
    const c = this.supabase;
    const needle = term.trim();
    if (!c || needle.length < 2) return [];
    const safe = needle.replace(/[%_,]/g, ' ');
    const { data, error } = await c
      .from('chat_messages')
      .select(COLUMNS)
      .is('deleted_at', null)
      .eq('message_type', 'text')
      .eq('thread_id', threadId)
      .ilike('text_content', `%${safe}%`)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) {
      this.setError('Search failed. Check your connection and retry.');
      return [];
    }
    return ((data ?? []) as unknown as ChatMessageRow[]).map((r) => this.mapRow(r));
  }

  // ---------- permanent deletion and export ----------
  private async removeFiles(paths: unknown): Promise<void> {
    const all = ((paths ?? []) as string[]).filter((p) => !p.startsWith('data:') && !p.startsWith('storage:'));
    if (!this.supabase || all.length === 0) return;
    const files = all.filter((p) => p.includes('/files/'));
    const voice = all.filter((p) => !p.includes('/files/'));
    if (voice.length) {
      const { error } = await this.supabase.storage.from(VOICE_BUCKET).remove(voice);
      if (error) console.warn('[authaly:voice_delete]', error.message);
    }
    if (files.length) {
      const { error } = await this.supabase.storage.from(FILE_BUCKET).remove(files);
      if (error) console.warn('[authaly:file_delete]', error.message);
    }
  }

  /** Administrators may delete anything; the server limits students to their own messages. */
  public async deleteMessages(ids: string[]): Promise<boolean> {
    if (!this.supabase) return false;
    const { data, error } = await this.supabase.rpc('chat_delete_messages', { p_ids: ids });
    if (error) {
      this.setError('Could not delete. Check your connection and try again.');
      return false;
    }
    this.state.messages = this.state.messages.filter((m) => !ids.includes(m.id));
    this.notify();
    await this.removeFiles(data);
    return true;
  }

  public async deleteThreads(threadIds: string[]): Promise<boolean> {
    if (!this.supabase) return false;
    const { data, error } = await this.supabase.rpc('chat_delete_threads', { p_threads: threadIds });
    if (error) {
      this.setError('Could not delete. Administrator verification is required.');
      return false;
    }
    this.state.messages = this.state.messages.filter((m) => !threadIds.includes(m.threadId));
    this.notify();
    await this.removeFiles(data);
    await this.refreshUnread();
    return true;
  }

  /** Every stored message of the chosen conversations, oldest first. Throws instead of returning a partial file. */
  public async fetchForExport(threadIds: string[]): Promise<ChatMessage[]> {
    if (!this.supabase) throw new Error('Not connected.');
    const all: ChatMessage[] = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await this.supabase
        .from('chat_messages')
        .select(COLUMNS)
        .in('thread_id', threadIds)
        .is('deleted_at', null)
        .order('created_at')
        .order('id')
        .range(from, from + 499);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as unknown as ChatMessageRow[];
      all.push(...rows.map((r) => this.mapRow(r)));
      if (rows.length < 500) return all;
    }
  }

  public getConversation(targetId: string): ChatMessage[] {
    return this.state.messages.filter((m) => m.threadId === targetId);
  }

  /** Student view: own conversation plus global broadcasts, oldest first. */
  public getStudentThread(): ChatMessage[] {
    const me = this.identity;
    if (!me) return [];
    return this.state.messages.filter((m) => m.threadId === me.uid || m.threadId === ALL_CLIENTS_ID);
  }

  // ---------- unread / read receipts ----------
  private scheduleUnreadRefresh(): void {
    if (this.unreadTimer !== null) return;
    this.unreadTimer = window.setTimeout(() => {
      this.unreadTimer = null;
      void this.refreshUnread();
    }, 600);
  }

  public async refreshUnread(): Promise<void> {
    const c = this.supabase;
    if (!c) return;
    const { data, error } = await c.rpc('chat_unread_counts');
    if (error) {
      console.warn('[authaly:unread]', error.message);
      return;
    }
    const map: Record<string, number> = {};
    for (const r of (data ?? []) as Array<{ thread: string; unread: number | string }>) {
      map[r.thread] = Number(r.unread);
    }
    this.state.unreadByThread = map;
    this.notify();
  }

  /** Marks the other party's messages as read. Only call while the conversation is actually visible. */
  public async markThreadRead(threadId: string): Promise<void> {
    const c = this.supabase;
    if (!c || !this.identity || threadId === ALL_CLIENTS_ID) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const { error } = await c.rpc('chat_mark_thread_read', { p_thread: threadId });
    if (error) {
      console.warn('[authaly:mark_read]', error.message);
      return;
    }
    this.state.unreadByThread = { ...(this.state.unreadByThread ?? {}), [threadId]: 0 };
    this.notify();
  }

  // ---------- sending ----------
  private buildOptimistic(
    id: string,
    recipientId: string,
    extra: Partial<ChatMessage> & Pick<ChatMessage, 'messageType'>
  ): ChatMessage | null {
    const me = this.identity;
    if (!me) return null;
    const threadId = me.isAdmin ? recipientId : me.uid;
    return {
      id,
      senderId: me.isAdmin ? CHAT_ADMIN_ID : me.uid,
      senderName: me.isAdmin ? CHAT_ADMIN_NAME : 'You',
      senderRole: me.isAdmin ? 'super_admin' : 'client',
      recipientId: me.isAdmin ? recipientId : CHAT_ADMIN_ID,
      threadId,
      createdAt: new Date().toISOString(),
      status: 'sending',
      ...extra,
    };
  }

  public async sendTextMessage(recipientId: string, text: string, replyToId?: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_TEXT) {
      this.setError(`Message is too long (maximum ${MAX_TEXT} characters).`);
      return;
    }
    await this.connect();
    const msg = this.buildOptimistic(newId(), recipientId, { messageType: 'text', textContent: trimmed, replyToId });
    if (!msg) {
      this.setError('You are not signed in.');
      return;
    }
    this.setDraft(recipientId, '');
    this.mergeMessages([msg]);
    await this.deliver(msg);
  }

  private async deliver(msg: ChatMessage): Promise<void> {
    const c = this.supabase;
    const me = this.identity;
    if (!c || !me) {
      this.patchMessage(msg.id, { status: 'failed', failureReason: 'Not connected.' });
      return;
    }
    this.patchMessage(msg.id, { status: 'sending', failureReason: undefined });
    const { data, error } = await c
      .from('chat_messages')
      .insert({
        id: msg.id,
        sender_id: me.uid,
        sender_name: '',
        sender_role: me.isAdmin ? 'super_admin' : 'client',
        recipient_id: msg.recipientId,
        message_type: msg.messageType,
        text_content: msg.textContent ?? null,
        media_storage_path: msg.mediaPath ?? null,
        duration_seconds: msg.durationSeconds ?? null,
        media_name: msg.mediaName ?? null,
        media_mime: msg.mediaMime ?? null,
        media_bytes: msg.mediaBytes ?? null,
        reply_to_id: msg.replyToId ?? null,
      })
      .select(COLUMNS)
      .single();

    if (error) {
      if (error.code === '23505') {
        // Row exists: an earlier attempt succeeded but its response was lost.
        this.patchMessage(msg.id, { status: 'sent', failureReason: undefined });
        void this.gapFill();
        return;
      }
      this.patchMessage(msg.id, { status: 'failed', failureReason: friendlyDbError(error) });
      return;
    }
    this.pendingVoice.delete(msg.id);
    this.pendingFiles.delete(msg.id);
    void this.pingChannel?.send({ type: 'broadcast', event: 'new', payload: { id: msg.id, thread: msg.threadId } }).catch(() => undefined);
    this.mergeMessages([this.mapRow(data as unknown as ChatMessageRow)]);
  }

  public async retryMessage(id: string): Promise<void> {
    const msg = this.state.messages.find((m) => m.id === id);
    if (!msg || msg.status !== 'failed') return;
    if (msg.messageType === 'voice') {
      if (this.pendingVoice.has(id)) await this.deliverVoice(msg);
      return;
    }
    if (msg.messageType === 'file') {
      if (this.pendingFiles.has(id)) await this.deliverFile(msg);
      return;
    }
    await this.deliver(msg);
  }

  private async retryAllFailed(): Promise<void> {
    const failed = this.state.messages.filter((m) => m.status === 'failed');
    for (const m of failed) await this.retryMessage(m.id);
  }

  public async sendVoiceNote(recipientId: string, note: RecordedVoiceNote): Promise<void> {
    await this.connect();
    const me = this.identity;
    if (!me) {
      this.setError('You are not signed in.');
      return;
    }
    if (note.sizeBytes > MAX_VOICE_BYTES) {
      this.setError('This recording is larger than 15 MB. Please record a shorter note.');
      return;
    }
    const id = newId();
    const threadId = me.isAdmin ? recipientId : me.uid;
    const base = note.mimeType.split(';')[0];
    const ext = base.includes('ogg') ? 'ogg' : base.includes('mp4') ? 'm4a' : base.includes('mpeg') ? 'mp3' : 'webm';
    const path = `${threadId}/${id}.${ext}`;
    const localUrl = URL.createObjectURL(note.blob);
    this.localBlobUrls.add(localUrl);

    const msg = this.buildOptimistic(id, recipientId, {
      messageType: 'voice',
      mediaPath: path,
      audioUrl: localUrl,
      durationSeconds: note.durationSeconds,
    });
    if (!msg) return;
    this.pendingVoice.set(id, { note, path });
    this.mergeMessages([msg]);
    await this.deliverVoice(msg);
  }

  /** Sends a photo or file. Large photos are shrunk first. Returns a message if it could not be sent. */
  public async sendFile(recipientId: string, original: File, caption?: string): Promise<string | null> {
    const early = fileProblem(original);
    if (early) return early;
    await this.connect();
    const me = this.identity;
    if (!me) return 'You are not signed in.';
    const file = await shrinkImage(original);
    const late = fileProblem(file);
    if (late) return late;
    const id = newId();
    const threadId = me.isAdmin ? recipientId : me.uid;
    const mime = mimeOf(file);
    const path = `${threadId}/files/${id}-${storageName(file.name)}`;
    const local = URL.createObjectURL(file);
    this.localBlobUrls.add(local);
    const msg = this.buildOptimistic(id, recipientId, {
      messageType: 'file', mediaPath: path, mediaName: cleanName(file.name), mediaMime: mime, mediaBytes: file.size,
      textContent: caption?.trim() ? caption.trim().slice(0, 1000) : cleanName(file.name), fileUrl: local,
    });
    if (!msg) return 'You are not signed in.';
    this.pendingFiles.set(id, { file, path, mime });
    this.mergeMessages([msg]);
    await this.deliverFile(msg);
    return null;
  }

  private async deliverFile(msg: ChatMessage): Promise<void> {
    const c = this.supabase;
    const pending = this.pendingFiles.get(msg.id);
    if (!c || !pending) { this.patchMessage(msg.id, { status: 'failed', failureReason: 'Not connected.' }); return; }
    this.patchMessage(msg.id, { status: 'sending', failureReason: undefined });
    const { error } = await c.storage.from(FILE_BUCKET).upload(pending.path, pending.file, { contentType: pending.mime, upsert: false });
    if (error && !/already exists|duplicate/i.test(error.message)) {
      this.patchMessage(msg.id, { status: 'failed', failureReason: 'The file did not upload. Check your connection and tap retry.' });
      return;
    }
    await this.deliver(msg);
  }

  private async deliverVoice(msg: ChatMessage): Promise<void> {
    const c = this.supabase;
    const pending = this.pendingVoice.get(msg.id);
    if (!c || !pending) {
      this.patchMessage(msg.id, { status: 'failed', failureReason: 'Not connected.' });
      return;
    }
    this.patchMessage(msg.id, { status: 'sending', failureReason: undefined });
    const base = pending.note.mimeType.split(';')[0];
    const contentType = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac'].includes(base)
      ? base
      : 'audio/webm';
    const { error } = await c.storage
      .from(VOICE_BUCKET)
      .upload(pending.path, new Blob([pending.note.blob], { type: contentType }), { contentType, upsert: false });
    if (error && !/already exists|duplicate/i.test(error.message)) {
      this.patchMessage(msg.id, {
        status: 'failed',
        failureReason: 'Voice upload failed. Check your connection and tap retry.',
      });
      return;
    }
    await this.deliver(msg);
  }

  // ---------- voice recording controls ----------
  public async startVoiceRecording(): Promise<void> {
    try {
      await voiceNoteRecorder.startRecording();
    } catch (e) {
      this.setError(describeMicError(e));
      return;
    }
    this.state.isRecordingVoice = true;
    this.state.isRecordingPaused = false;
    this.notify();
    this.startRecordingPing();
  }

  public pauseVoiceRecording(): void {
    voiceNoteRecorder.pause();
    this.state.isRecordingPaused = true;
    this.notify();
  }

  public resumeVoiceRecording(): void {
    voiceNoteRecorder.resume();
    this.state.isRecordingPaused = false;
    this.notify();
  }

  public cancelVoiceRecording(): void {
    voiceNoteRecorder.cancel();
    this.finishRecordingState();
  }

  /** Stop and return the note for preview; nothing is sent. */
  public async stopVoiceRecordingForPreview(): Promise<RecordedVoiceNote | null> {
    if (!this.state.isRecordingVoice) return null;
    try {
      const note = await voiceNoteRecorder.stopRecording();
      this.finishRecordingState();
      return note;
    } catch {
      this.finishRecordingState();
      this.setError('The recording could not be saved.');
      return null;
    }
  }

  /** Stop and send immediately (admin one-tap flow). */
  public async stopVoiceRecording(recipientId: string): Promise<void> {
    const note = await this.stopVoiceRecordingForPreview();
    if (note) await this.sendVoiceNote(recipientId, note);
  }

  public getRecordingSeconds(): number {
    return voiceNoteRecorder.elapsedSeconds();
  }

  private finishRecordingState(): void {
    this.state.isRecordingVoice = false;
    this.state.isRecordingPaused = false;
    this.stopRecordingPing();
    this.notify();
  }

  private startRecordingPing(): void {
    this.stopRecordingPing();
    const send = (active: boolean): void => {
      const me = this.identity;
      if (!me || !this.typingChannel) return;
      void this.typingChannel.send({
        type: 'broadcast',
        event: 'recording-signal',
        payload: { userId: me.isAdmin ? CHAT_ADMIN_ID : me.uid, threadId: this.activeThread(), active },
      });
    };
    send(true);
    this.recordingPing = window.setInterval(() => {
      if (!this.state.isRecordingPaused) send(true);
    }, 2500);
  }

  private stopRecordingPing(): void {
    if (this.recordingPing !== null) {
      window.clearInterval(this.recordingPing);
      this.recordingPing = null;
      const me = this.identity;
      if (me && this.typingChannel) {
        void this.typingChannel.send({
          type: 'broadcast',
          event: 'recording-signal',
          payload: { userId: me.isAdmin ? CHAT_ADMIN_ID : me.uid, threadId: this.activeThread(), active: false },
        });
      }
    }
  }

  private activeThread(): string {
    const me = this.identity;
    if (!me) return '';
    return me.isAdmin ? this.getActiveRecipient() : me.uid;
  }

  public async broadcastTyping(recipientId: string): Promise<void> {
    const me = this.identity;
    if (!me || !this.typingChannel) return;
    const now = Date.now();
    if (now - this.lastTypingSentAt < 2000) return;
    this.lastTypingSentAt = now;
    await this.typingChannel.send({
      type: 'broadcast',
      event: 'typing-signal',
      payload: { userId: me.isAdmin ? CHAT_ADMIN_ID : me.uid, threadId: me.isAdmin ? recipientId : me.uid },
    });
  }

  // ---------- administration ----------
  public async toggleChatEnabled(): Promise<void> {
    const c = this.supabase;
    if (!c || !this.identity?.isAdmin) return;
    const next = !this.state.isChatEnabled;
    const { error } = await c.rpc('chat_set_enabled', { p_enabled: next });
    if (error) {
      this.setError('Could not change chat availability. Administrator verification is required.');
      return;
    }
    this.state.isChatEnabled = next;
    this.notify();
  }

  /** Hide a message (soft delete, audited on the server, reversible by a database admin). */
  public async moderateMessage(id: string, reason?: string): Promise<boolean> {
    const c = this.supabase;
    if (!c || !this.identity?.isAdmin) return false;
    const { error } = await c.rpc('chat_moderate_message', { p_id: id, p_reason: reason ?? null });
    if (error) {
      this.setError('Could not hide the message. Administrator verification is required.');
      return false;
    }
    this.removeMessage(id);
    return true;
  }
}

export const chatEngine = new ChatService();
