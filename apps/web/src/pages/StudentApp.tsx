import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getSupabaseClient, type StudentSession } from '../services/authService';
import {
  ALL_CLIENTS_ID,
  CHAT_ADMIN_ID,
  chatEngine,
  type ChatEngineState,
  type ChatMessage,
} from '../services/chatService';
import type { RecordedVoiceNote } from '../services/voiceNoteService';
import { BookOpen, HelpCircle, Home, MessageCircle, Newspaper, Radio, UserCircle, Wifi, WifiOff } from 'lucide-react';
import { Profile } from '../components/student/Profile';
import { ChatAudio } from '../components/ChatAudio';
import { NotificationBell } from '../components/NotificationBell';
import { Learning, type LearningTab } from '../components/student/Learning';
import { LiveRoom } from '../components/student/LiveRoom';

const TABS = [
  ['home', 'Home', Home],
  ['lessons', 'Lessons', BookOpen],
  ['quizzes', 'Quizzes', HelpCircle],
  ['news', 'News', Newspaper],
  ['live', 'Live', Radio],
  ['chat', 'Chat', MessageCircle],
] as const;
type Tab = (typeof TABS)[number][0] | 'profile';

interface Props {
  session: StudentSession;
  onSignOut: () => void | Promise<void>;
}

const EMPTY_STATE: ChatEngineState = {
  isChatEnabled: true,
  messages: [],
  typingUsers: {},
  isRecordingVoice: false,
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const StudentApp: React.FC<Props> = ({ session, onSignOut }) => {
  const [chat, setChat] = useState<ChatEngineState>(EMPTY_STATE);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [recSeconds, setRecSeconds] = useState(0);
  const [preview, setPreview] = useState<{ note: RecordedVoiceNote; url: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const uid = session.userId;
  const [tab, setTab] = useState<Tab>('home');
  const learningTab: LearningTab | null = tab === 'chat' || tab === 'live' || tab === 'profile' ? null : tab;
  const [name, setName] = useState(session.fullName);
  const [network, setNetwork] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setNetwork(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const unsub = chatEngine.subscribe(setChat);
    void chatEngine.connect();
    return unsub;
  }, []);

  // Presence heartbeat: low-frequency, only while the page is visible.
  useEffect(() => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const beat = (online: boolean) => {
      void client.rpc('client_heartbeat', { p_online: online }).then(({ error }) => {
        if (error) console.warn('[authaly:heartbeat]', error.message);
      });
    };
    beat(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') beat(true);
    }, 120000);
    const onHide = () => beat(false);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
      beat(false);
    };
  }, []);

  const thread = useMemo(
    () => chat.messages.filter((m) => m.threadId === uid || m.threadId === ALL_CLIENTS_ID),
    [chat.messages, uid]
  );
  const unread = chat.unreadByThread?.[uid] ?? 0;

  // Mark the administrator's messages as read only while the conversation is visible.
  useEffect(() => {
    if (tab === 'chat' && unread > 0 && document.visibilityState === 'visible') void chatEngine.markThreadRead(uid);
  }, [tab, unread, uid, thread.length]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [tab, thread.length]);

  // Recording timer
  useEffect(() => {
    if (!chat.isRecordingVoice) return;
    const t = window.setInterval(() => setRecSeconds(chatEngine.getRecordingSeconds()), 500);
    return () => window.clearInterval(t);
  }, [chat.isRecordingVoice]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const adminTyping = Boolean(chat.typingUsers[CHAT_ADMIN_ID]);
  const adminRecording = Boolean(chat.recordingUsers?.[CHAT_ADMIN_ID]);
  const online = chat.connection === 'online';
  const hasMore = Boolean(chat.hasMoreByThread?.[uid]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft;
    if (!text.trim()) return;
    setDraft('');
    const reply = replyTo?.id;
    setReplyTo(null);
    await chatEngine.sendTextMessage(uid, text, reply);
  };

  const onDraft = (v: string) => {
    setDraft(v);
    void chatEngine.broadcastTyping(uid);
  };

  const stopForPreview = async () => {
    const note = await chatEngine.stopVoiceRecordingForPreview();
    if (note) setPreview({ note, url: URL.createObjectURL(note.blob) });
  };

  const sendPreview = async () => {
    if (!preview) return;
    const { note } = preview;
    setPreview(null);
    await chatEngine.sendVoiceNote(uid, note);
  };

  const copy = async (m: ChatMessage) => {
    if (!m.textContent) return;
    try {
      await navigator.clipboard.writeText(m.textContent);
      setCopied(m.id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      chatEngine.clearError();
    }
  };

  const quoted = (id?: string): ChatMessage | undefined => (id ? chat.messages.find((m) => m.id === id) : undefined);
  const btn = 'min-h-[44px] min-w-[44px] px-3 rounded-xl text-sm font-semibold';

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] text-[#0A0D14]" style={{ height: '100dvh' }}>
      <header className="authaly-glass-bar sticky top-0 z-20 flex h-16 items-center justify-between gap-2 px-4">
        <div className="flex items-center gap-2">
          <img src="/brand/autar-logo.png" alt="" className="h-10 w-auto" />
          <span className="font-extrabold tracking-[0.15em]">AUTHALY</span>
        </div>
        <div className="flex items-center gap-2">
          <span role="status" className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${!network ? 'bg-red-50 text-red-700' : online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {network ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {!network ? 'Offline' : online ? 'Connected' : 'Connecting'}
          </span>
          <NotificationBell onOpen={(target) => setTab(TABS.find(([id]) => id === target)?.[0] ?? 'home')} />
          <button type="button" aria-label="Profile and settings" onClick={() => setTab('profile')} className="p-1">
            <UserCircle className={`h-7 w-7 ${tab === 'profile' ? 'text-[#0055FF]' : 'text-slate-600'}`} />
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col max-w-2xl w-full mx-auto min-h-0">
        <Learning tab={learningTab} />
        {tab === 'profile' && (
          <Profile userId={uid} name={name} email={session.email} onName={setName} onSignOut={() => void onSignOut()} />
        )}
        <LiveRoom visible={tab === 'live'} userId={uid} />
        {tab === 'chat' && (
        <>
        <div className="px-4 pt-4">
          <h1 className="text-lg font-bold">Chat with your administrator</h1>
          <p className="text-xs text-[#64748B]">Private to you and the administrator. Broadcasts appear here too.</p>
        </div>

        {chat.lastError && (
          <div role="alert" className="mx-4 mt-3 flex items-start justify-between gap-3 rounded-xl bg-red-50 text-red-800 text-sm px-3 py-2">
            <span>{chat.lastError}</span>
            <button type="button" className="font-semibold underline" onClick={() => chatEngine.clearError()}>
              Dismiss
            </button>
          </div>
        )}
        {!chat.isChatEnabled && (
          <div role="status" className="mx-4 mt-3 rounded-xl bg-amber-50 text-amber-800 text-sm px-3 py-2">
            Chat is temporarily closed by the administrator. You can still read earlier messages.
          </div>
        )}

        <div className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
          {hasMore && (
            <button type="button" onClick={() => void chatEngine.loadOlder(uid)} className={`${btn} w-full border border-[#E2E8F0] bg-white`}>
              Load earlier messages
            </button>
          )}
          {thread.length === 0 && (
            <p className="text-center text-sm text-white py-10">No messages yet. Say hello to start the conversation.</p>
          )}
          {thread.map((m) => {
            const mine = m.senderRole === 'client';
            const q = quoted(m.replyToId);
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 break-words shadow-sm ${
                    mine ? 'bg-[#0055FF] text-white rounded-br-sm' : 'bg-white text-[#0A0D14] rounded-bl-sm'
                  }`}
                >
                  {m.threadId === ALL_CLIENTS_ID && (
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#00C8FF] mb-1">Announcement</div>
                  )}
                  {q && (
                    <div className="mb-2 rounded-lg bg-black/10 px-2 py-1 text-xs opacity-80 truncate">
                      {q.messageType === 'voice' ? 'Voice message' : q.textContent}
                    </div>
                  )}
                  {m.messageType === 'voice' ? (
                    <ChatAudio url={m.audioUrl} seconds={m.durationSeconds} />
                  ) : (
                    <p className="text-sm whitespace-pre-wrap">{m.textContent}</p>
                  )}
                  <div className="mt-1 flex items-center gap-3 text-[11px] opacity-70">
                    <span>{formatTime(m.createdAt)}</span>
                    {mine && m.status === 'sending' && <span>Sending…</span>}
                    {mine && m.status === 'sent' && <span>{m.readAt ? 'Seen' : 'Sent'}</span>}
                    {m.status === 'failed' && (
                      <button type="button" onClick={() => void chatEngine.retryMessage(m.id)} className="font-bold text-red-400 underline min-h-[24px]">
                        Failed · Retry
                      </button>
                    )}
                    {m.status === 'sent' && (
                      <button type="button" onClick={() => setReplyTo(m)} className="underline min-h-[24px]">
                        Reply
                      </button>
                    )}
                    {m.messageType === 'text' && (
                      <button type="button" onClick={() => void copy(m)} className="underline min-h-[24px]">
                        {copied === m.id ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                  {m.status === 'failed' && m.failureReason && (
                    <div className="mt-1 text-[11px] text-red-300">{m.failureReason}</div>
                  )}
                </div>
              </div>
            );
          })}
          {(adminTyping || adminRecording) && (
            <div className="text-xs text-white" role="status">
              {adminRecording ? 'Administrator is recording a voice message…' : 'Administrator is typing…'}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t border-[#E2E8F0] bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {replyTo && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-[#F1F5F9] px-3 py-1 text-xs">
              <span className="truncate">Replying to: {replyTo.messageType === 'voice' ? 'Voice message' : replyTo.textContent}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="min-h-[32px] min-w-[32px] font-bold">
                ×
              </button>
            </div>
          )}

          {chat.isRecordingVoice ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-red-600" role="status">
                ● {chat.isRecordingPaused ? 'Paused' : 'Recording'} {formatClock(recSeconds)}
              </span>
              <div className="flex gap-2">
                <button type="button" className={`${btn} border border-[#E2E8F0]`} onClick={() => chatEngine.cancelVoiceRecording()}>
                  Cancel
                </button>
                {chat.isRecordingPaused ? (
                  <button type="button" className={`${btn} border border-[#E2E8F0]`} onClick={() => chatEngine.resumeVoiceRecording()}>
                    Resume
                  </button>
                ) : (
                  <button type="button" className={`${btn} border border-[#E2E8F0]`} onClick={() => chatEngine.pauseVoiceRecording()}>
                    Pause
                  </button>
                )}
                <button type="button" className={`${btn} bg-[#0055FF] text-white`} onClick={() => void stopForPreview()}>
                  Stop
                </button>
              </div>
            </div>
          ) : preview ? (
            <div className="space-y-2">
              <audio controls src={preview.url} className="w-full h-10">
                <track kind="captions" />
              </audio>
              <div className="flex justify-end gap-2">
                <button type="button" className={`${btn} border border-[#E2E8F0]`} onClick={() => setPreview(null)}>
                  Delete
                </button>
                <button
                  type="button"
                  className={`${btn} border border-[#E2E8F0]`}
                  onClick={() => {
                    setPreview(null);
                    void chatEngine.startVoiceRecording();
                  }}
                >
                  Re-record
                </button>
                <button type="button" className={`${btn} bg-[#0055FF] text-white`} onClick={() => void sendPreview()}>
                  Send voice message
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={send} className="flex items-end gap-2">
              <textarea
                value={draft}
                onChange={(e) => onDraft(e.target.value)}
                rows={1}
                maxLength={4000}
                placeholder="Write a message"
                aria-label="Message"
                disabled={!chat.isChatEnabled}
                className="flex-1 min-h-[44px] max-h-32 resize-none rounded-xl border border-[#E2E8F0] px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#0055FF] disabled:bg-[#F1F5F9]"
              />
              <button
                type="button"
                aria-label="Record voice message"
                disabled={!chat.isChatEnabled}
                onClick={() => void chatEngine.startVoiceRecording()}
                className={`${btn} border border-[#E2E8F0] disabled:opacity-50`}
              >
                Voice
              </button>
              <button
                type="submit"
                disabled={!draft.trim() || !chat.isChatEnabled}
                className={`${btn} bg-[#0055FF] text-white disabled:opacity-50`}
              >
                Send
              </button>
            </form>
          )}
        </div>
        </>
        )}
      </main>

      <nav className="authaly-glass-bar grid shrink-0 grid-cols-6 pb-1">
        {TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={`flex min-h-[60px] flex-col items-center justify-center gap-1 text-[10px] ${tab === id ? 'font-bold text-[#0055FF]' : 'text-slate-500'}`}
          >
            <span className={`relative rounded-2xl px-3 py-1 ${tab === id ? 'authaly-nav-active' : ''}`}>
              <Icon className="h-5 w-5" />
              {id === 'chat' && unread > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
              )}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
};
