import { getSupabaseClient } from './authService';
import { voiceNoteRecorder } from './voiceNoteService';
import { recordAuditEvent } from './auditService';
import { uploadVoice } from './voiceStorage';
import type { RealtimeChannel } from '@supabase/supabase-js';

export type ChatMessageType = 'text' | 'voice';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'super_admin' | 'client';
  recipientId: string; // 'ALL_CLIENTS' for broadcast to all clients, or specific client ID
  messageType: ChatMessageType;
  textContent?: string;
  audioUrl?: string;
  durationSeconds?: number;
  createdAt: string;
}

export interface ChatEngineState {
  isChatEnabled: boolean;
  messages: ChatMessage[];
  typingUsers: Record<string, boolean>;
  isRecordingVoice: boolean;
}

interface ChatMessageRow {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role: 'super_admin' | 'client';
  recipient_id: string;
  message_type: 'text' | 'voice' | 'file';
  text_content: string | null;
  media_storage_path: string | null;
  duration_seconds: number | null;
  created_at: string;
}

type ChatListener = (state: ChatEngineState) => void;

// chat_messages.id is a UUID column. getRandomValues also works over plain http.
function newMessageId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const CHAT_ADMIN_ID = 'admin-governance-node';
export const CHAT_ADMIN_NAME = 'Super Administrator';
export const ALL_CLIENTS_ID = 'ALL_CLIENTS';
export const ALL_CLIENTS_LABEL = 'All Clients (Global Broadcast)';

const MESSAGES_STORAGE_KEY = 'authaly.chat.messages.live.v2';
const DRAFTS_STORAGE_KEY = 'authaly.chat.drafts.live.v2';
const ACTIVE_RECIPIENT_STORAGE_KEY = 'authaly.chat.activeRecipient.live.v2';
const CHAT_ENABLED_STORAGE_KEY = 'authaly.chat.enabled.live.v2';
const CHAT_ROOM = 'authaly-live-chat';

class ChatService {
  private state: ChatEngineState = {
    isChatEnabled: true,
    messages: [],
    typingUsers: {},
    isRecordingVoice: false,
  };

  private listeners: Set<ChatListener> = new Set();
  private channel: RealtimeChannel | null = null;
  private typingTimeouts: Record<string, number> = {};
  private hasLoadedDb = false;

  constructor() {
    this.loadLocalState();
  }

  private loadLocalState(): void {
    try {
      localStorage.removeItem('authaly.chat.messages');
      const rawMessages = localStorage.getItem(MESSAGES_STORAGE_KEY);
      if (rawMessages) {
        const parsed = JSON.parse(rawMessages) as ChatMessage[];
        if (Array.isArray(parsed)) {
          this.state.messages = parsed;
        }
      }
      const rawEnabled = localStorage.getItem(CHAT_ENABLED_STORAGE_KEY);
      if (rawEnabled !== null) {
        this.state.isChatEnabled = rawEnabled === 'true';
      }
    } catch {
      this.state.messages = [];
    }
  }

  private saveLocalMessages(): void {
    try {
      localStorage.setItem(MESSAGES_STORAGE_KEY, JSON.stringify(this.state.messages));
    } catch {
      // Ignore storage quota errors
    }
  }

  public getDraft(recipientId: string): string {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      if (!raw) return '';
      const map = JSON.parse(raw) as Record<string, string>;
      return typeof map[recipientId] === 'string' ? map[recipientId] : '';
    } catch {
      return '';
    }
  }

  public setDraft(recipientId: string, text: string): void {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      if (text.length === 0) {
        delete map[recipientId];
      } else {
        map[recipientId] = text;
      }
      localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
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
      // Ignore storage errors
    }
  }

  private mapRowToMessage(row: ChatMessageRow): ChatMessage {
    return {
      id: row.id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      senderRole: row.sender_role,
      recipientId: row.recipient_id,
      messageType: row.message_type === 'voice' ? 'voice' : 'text',
      textContent: row.text_content ?? undefined,
      audioUrl: row.media_storage_path ?? undefined,
      durationSeconds: row.duration_seconds ?? undefined,
      createdAt: row.created_at,
    };
  }

  private mergeMessages(incoming: ChatMessage[]): void {
    const byId = new Map<string, ChatMessage>();
    for (const msg of this.state.messages) {
      byId.set(msg.id, msg);
    }
    for (const msg of incoming) {
      const existing = byId.get(msg.id);
      byId.set(msg.id, {
        ...existing,
        ...msg,
        audioUrl: msg.audioUrl || existing?.audioUrl,
      });
    }
    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    this.state.messages = merged;
    this.saveLocalMessages();
    this.notify();
  }

  private async loadDatabaseMessages(): Promise<void> {
    const { client: supabase } = getSupabaseClient();
    if (!supabase) return;

    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .order('created_at', { ascending: true })
        .limit(500);

      if (!error && data && Array.isArray(data)) {
        const mapped = (data as ChatMessageRow[]).map((row) => this.mapRowToMessage(row));
        this.mergeMessages(mapped);
        this.hasLoadedDb = true;
      }
    } catch {
      // Retain local messages if offline
    }
  }

  private async persistMessageToDatabase(msg: ChatMessage): Promise<void> {
    const { client: supabase } = getSupabaseClient();
    if (!supabase) return;

    try {
      const { error } = await supabase.from('chat_messages').upsert(
        {
          id: msg.id,
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          sender_role: msg.senderRole,
          recipient_id: msg.recipientId,
          message_type: msg.messageType,
          text_content: msg.textContent ?? null,
          media_storage_path: msg.audioUrl ?? null,
          duration_seconds: msg.durationSeconds ?? null,
          created_at: msg.createdAt,
        },
        { onConflict: 'id' }
      );
      if (error) window.alert(`Message was not delivered: ${error.message}`);
    } catch {
      // Message remains safely persisted in localStorage
    }
  }

  public subscribe(listener: ChatListener): () => void {
    this.listeners.add(listener);
    listener({
      ...this.state,
      messages: [...this.state.messages],
      typingUsers: { ...this.state.typingUsers },
    });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot: ChatEngineState = {
      ...this.state,
      messages: [...this.state.messages],
      typingUsers: { ...this.state.typingUsers },
    };
    this.listeners.forEach((listener) => listener(snapshot));
  }

  public async connect(): Promise<void> {
    if (!this.hasLoadedDb) {
      await this.loadDatabaseMessages();
    }

    const { client: supabase } = getSupabaseClient();
    if (!supabase || this.channel) return;

    this.channel = supabase.channel(`chat-room:${CHAT_ROOM}`, {
      config: { broadcast: { self: false } },
    });

    this.channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        ({ new: row }) => {
          if (!row) return;
          const mapped = this.mapRowToMessage(row as ChatMessageRow);
          this.mergeMessages([mapped]);
        }
      )
      .on('broadcast', { event: 'typing-signal' }, ({ payload }) => {
        if (!payload || typeof payload.userId !== 'string') return;
        const userId = payload.userId as string;
        this.state.typingUsers[userId] = true;
        this.notify();

        if (this.typingTimeouts[userId]) {
          window.clearTimeout(this.typingTimeouts[userId]);
        }
        this.typingTimeouts[userId] = window.setTimeout(() => {
          delete this.state.typingUsers[userId];
          this.notify();
        }, 2500);
      })
      .on('broadcast', { event: 'chat-availability' }, ({ payload }) => {
        if (payload && typeof payload.isChatEnabled === 'boolean') {
          this.state.isChatEnabled = payload.isChatEnabled;
          try {
            localStorage.setItem(CHAT_ENABLED_STORAGE_KEY, String(this.state.isChatEnabled));
          } catch {
            // ignore
          }
          this.notify();
        }
      });

    await this.channel.subscribe();
  }

  public async toggleChatEnabled(): Promise<void> {
    this.state.isChatEnabled = !this.state.isChatEnabled;
    try {
      localStorage.setItem(CHAT_ENABLED_STORAGE_KEY, String(this.state.isChatEnabled));
    } catch {
      // ignore
    }
    this.notify();

    if (this.channel) {
      await this.channel.send({
        type: 'broadcast',
        event: 'chat-availability',
        payload: { isChatEnabled: this.state.isChatEnabled },
      });
    }

    await recordAuditEvent(
      'chat',
      this.state.isChatEnabled ? 'Live Chat Enabled' : 'Live Chat Disabled',
      `Global client chat availability set to ${this.state.isChatEnabled ? 'OPEN' : 'LOCKED'}`
    );
  }

  public getConversation(targetId: string): ChatMessage[] {
    if (targetId === ALL_CLIENTS_ID) {
      return this.state.messages.filter((m) => m.recipientId === ALL_CLIENTS_ID);
    }
    return this.state.messages.filter(
      (m) =>
        (m.senderId === targetId && m.recipientId === CHAT_ADMIN_ID) ||
        (m.senderId === CHAT_ADMIN_ID && m.recipientId === targetId)
    );
  }

  public async sendTextMessage(recipientId: string, text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;

    const msg: ChatMessage = {
      id: newMessageId(),
      senderId: CHAT_ADMIN_ID,
      senderName: CHAT_ADMIN_NAME,
      senderRole: 'super_admin',
      recipientId,
      messageType: 'text',
      textContent: trimmed,
      createdAt: new Date().toISOString(),
    };

    // Clear draft only when message is actually sent
    this.setDraft(recipientId, '');
    this.mergeMessages([msg]);
    await this.persistMessageToDatabase(msg);
  }

  public async startVoiceRecording(): Promise<void> {
    await voiceNoteRecorder.startRecording();
    this.state.isRecordingVoice = true;
    this.notify();
  }

  public async stopVoiceRecording(recipientId: string): Promise<void> {
    if (!this.state.isRecordingVoice) return;
    const note = await voiceNoteRecorder.stopRecording();
    this.state.isRecordingVoice = false;
    this.notify();

    let reference = '';
    while (!reference) {
      try {
        reference = await uploadVoice(`admin/${recipientId}`, note.blob);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        if (!window.confirm(`${reason}\n\nPress OK to retry, or Cancel to discard the recording.`)) return;
      }
    }

    const msg: ChatMessage = {
      id: newMessageId(),
      senderId: CHAT_ADMIN_ID,
      senderName: CHAT_ADMIN_NAME,
      senderRole: 'super_admin',
      recipientId,
      messageType: 'voice',
      audioUrl: reference,
      durationSeconds: note.durationSeconds,
      createdAt: new Date().toISOString(),
    };

    this.mergeMessages([msg]);
    await this.persistMessageToDatabase(msg);
  }

  public async broadcastTyping(recipientId: string): Promise<void> {
    if (!this.channel) return;
    await this.channel.send({
      type: 'broadcast',
      event: 'typing-signal',
      payload: { userId: CHAT_ADMIN_ID, recipientId },
    });
  }
}

export const chatEngine = new ChatService();
