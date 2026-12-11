import { PeerChatButton } from '../components/student/PeerChat';
import { confirmDialog } from '../services/dialog';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { quickReplies } from '../services/quickReplies';
import { useNetwork } from '../services/network';
import { getSupabaseClient, type StudentSession } from '../services/authService';
import {
  ALL_CLIENTS_ID,
  CHAT_ADMIN_ID,
  chatEngine,
  type ChatEngineState,
  type ChatMessage,
} from '../services/chatService';
import type { RecordedVoiceNote } from '../services/voiceNoteService';
import {
  ArrowLeft, BookOpen, Check, CheckCheck, HelpCircle, Home, Megaphone, MessageCircle, Mic, Newspaper, Pause, Play,
  Radio, Send, Trash2, UserCircle, Wifi, WifiOff, X,
} from 'lucide-react';
import { Profile } from '../components/student/Profile';
import { UserAvatar } from '../components/Avatar';
import { AttachButton, FileBubble, messageLabel } from '../components/ChatAttach';
import { ThemeToggle } from '../components/ThemeToggle';
import { MaintenanceBanner } from '../components/MaintenanceBanner';
import { useSiteConfig } from '../services/siteConfig';
import { LogoLoader } from '../components/LogoLoader';
import { ChatAudio } from '../components/ChatAudio';
import { NotificationBell } from '../components/NotificationBell';
import { Learning, type LearningTab } from '../components/student/Learning';
import { LiveRoom } from '../components/student/LiveRoom';
import { BrandLogo, BrandName } from '../components/Brand';


const QuranHub = React.lazy(() => import('../components/student/QuranHub').then((m) => ({ default: m.QuranHub })));

const TABS = [
  ['home', 'Home', Home],
  ['lessons', 'Lessons', BookOpen],
  ['quizzes', 'Quizzes', HelpCircle],
  ['news', 'News', Newspaper],
  ['live', 'Live', Radio],
  ['chat', 'Chat', MessageCircle],
] as const;
type Tab = (typeof TABS)[number][0] | 'profile' | 'quran';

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
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const uid = session.userId;
  const site = useSiteConfig();
  const [tab, setTab] = useState<Tab>('home');
  const learningTab: LearningTab | null = tab === 'chat' || tab === 'live' || tab === 'profile' || tab === 'quran' ? null : tab;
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

  const [chatReady, setChatReady] = useState(false);
  const [contentReady, setContentReady] = useState(false);
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [classLive, setClassLive] = useState(false);
  const speed = useNetwork();
  const onContentReady = useCallback(() => setContentReady(true), []);

  useEffect(() => {
    const unsub = chatEngine.subscribe(setChat);
    chatEngine
      .loadAllHistory()
      .catch((e) => console.warn('[authaly:preload]', e))
      .finally(() => setChatReady(true));
    // A weak network must never trap the learner on the loading screen.
    const timer = window.setTimeout(() => setWaitedTooLong(true), 20000);
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);
  const loading = !waitedTooLong && !(chatReady && contentReady);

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
  }, [tab, thread.length, loading]);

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

  const latest = thread[thread.length - 1];
  const suggestions = latest && latest.senderRole !== 'client' && !draft && !replyTo && chat.isChatEnabled
    ? quickReplies({ text: latest.messageType === 'text' ? latest.textContent : undefined, voice: latest.messageType === 'voice' }, 'student')
    : [];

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

  const pickedMessages = thread.filter((m) => picked.includes(m.id));
  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const copyPicked = async () => {
    try {
      await navigator.clipboard.writeText(pickedMessages.map((m) => m.textContent).filter(Boolean).join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      chatEngine.clearError();
    }
  };
  const deletePicked = async () => {
    if (!(await confirmDialog({ title: 'Delete these messages?', message: `Delete ${picked.length} message(s) for everyone? This cannot be undone.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    const ids = picked;
    setPicked([]);
    void chatEngine.deleteMessages(ids);
  };

  const quoted = (id?: string): ChatMessage | undefined => (id ? chat.messages.find((m) => m.id === id) : undefined);
  const dayLabel = (iso: string) => {
    const day = new Date(iso).toDateString();
    if (day === new Date().toDateString()) return 'Today';
    if (day === new Date(Date.now() - 86400000).toDateString()) return 'Yesterday';
    return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const round = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-full disabled:opacity-40';
  const status = adminRecording ? 'recording audio…' : adminTyping ? 'typing…' : '';

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] text-[#0A0D14]" style={{ height: '100dvh' }}>
      {loading && (
        <div role="status" className="authaly-chat-bg fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 text-white">
          <LogoLoader light label={contentReady ? 'Loading your messages…' : 'Loading your classroom…'} />
        </div>
      )}
      <header className="authaly-glass-bar sticky top-0 z-20 flex h-16 items-center justify-between gap-2 px-4">
        <div className="flex items-center gap-2">
          <BrandLogo alt="" className="h-10 w-auto" />
          <BrandName className="font-extrabold uppercase tracking-[0.15em]" />
        </div>
        <div className="flex items-center gap-2">
          <span role="status" className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${!network ? 'bg-red-50 text-red-700' : online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {network ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {!network ? 'Offline' : !online ? 'Connecting' : speed === 'slow' ? 'Weak network' : 'Connected'}
          </span>
          <ThemeToggle />
          <NotificationBell onOpen={(target) => setTab(target === 'quran' || target === 'profile' ? target : TABS.find(([id]) => id === target)?.[0] ?? 'home')} />
          <button type="button" aria-label="Profile and settings" onClick={() => setTab('profile')} className="p-1">
            <UserCircle className={`h-7 w-7 ${tab === 'profile' ? 'text-[#0055FF]' : 'text-slate-600'}`} />
          </button>
        </div>
      </header>
      <MaintenanceBanner />

      {classLive && tab !== 'live' && (
        <button type="button" onClick={() => setTab('live')} className="flex items-center justify-center gap-2 bg-red-600 py-2 text-sm font-bold text-white">
          <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Teacher is live. Tap to join
        </button>
      )}
      <main className="flex-1 flex flex-col max-w-2xl w-full mx-auto min-h-0">
        <Learning tab={learningTab} onReady={onContentReady} />
        {tab === 'profile' && (
          <Profile userId={uid} name={name} email={session.email} onName={setName} onSignOut={() => void onSignOut()} onQuran={() => setTab('quran')} />
        )}
        {tab === 'quran' && (
          <Suspense fallback={<div role="status" aria-label="Loading" className="flex-1 p-4"><div className="authaly-skeleton h-64 rounded-3xl" /></div>}>
            <QuranHub userId={uid} onBack={() => setTab('profile')} />
          </Suspense>
        )}
        <LiveRoom visible={tab === 'live'} userId={uid} onLive={setClassLive} onOpen={() => setTab('live')} />
        {tab === 'chat' && (
        <div className="fixed inset-0 z-40 mx-auto flex max-w-2xl flex-col bg-[#F8FAFC]" style={{ height: '100dvh' }}>
        {picked.length > 0 ? (
          <div className="flex items-center gap-1 border-b border-[#E2E8F0] bg-white px-2 py-2">
            <button type="button" aria-label="Cancel selection" className="p-2" onClick={() => setPicked([])}><X className="h-5 w-5" /></button>
            <span className="flex-1 text-sm font-bold">{picked.length} selected</span>
            {picked.length === 1 && pickedMessages[0]?.status === 'sent' && <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold" onClick={() => { setReplyTo(pickedMessages[0]); setPicked([]); }}>Reply</button>}
            {pickedMessages.some((m) => m.textContent) && <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold" onClick={() => void copyPicked()}>{copied ? 'Copied' : 'Copy'}</button>}
            {pickedMessages.every((m) => m.senderRole === 'client') && <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold text-red-600" onClick={deletePicked}>Delete</button>}
          </div>
        ) : (
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-white px-2 py-2">
            <button type="button" aria-label="Back" className="p-2" onClick={() => setTab('home')}><ArrowLeft className="h-5 w-5" /></button>
            <UserAvatar id="admin-governance-node" name="Teacher" size={40} />
            <div className="min-w-0">
              <h1 className="text-sm font-bold">Teacher</h1>
              {status && <p role="status" className="text-xs text-[#0055FF]">{status}</p>}
            </div>
            <PeerChatButton userId={uid} />
          </div>
        )}

        {chat.lastError && (
          <div role="alert" className="flex items-center justify-between gap-3 bg-red-50 px-4 py-2 text-sm text-red-800">
            <span>{chat.lastError}</span>
            <button type="button" aria-label="Dismiss" onClick={() => chatEngine.clearError()}><X className="h-4 w-4" /></button>
          </div>
        )}
        {!chat.isChatEnabled && (
          <div role="status" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">Chat is closed for now.</div>
        )}

        <div className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto px-3 py-3" aria-live="polite">
          {hasMore && (
            <button type="button" onClick={() => void chatEngine.loadOlder(uid)} className="mx-auto mb-3 block rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white">
              Earlier messages
            </button>
          )}
          {thread.length === 0 && <p className="py-16 text-center text-sm text-white/80">Say hello 👋</p>}
          {thread.map((m, index) => {
            const mine = m.senderRole === 'client';
            const q = quoted(m.replyToId);
            const newDay = index === 0 || new Date(thread[index - 1].createdAt).toDateString() !== new Date(m.createdAt).toDateString();
            return (
              <React.Fragment key={m.id}>
                {newDay && (
                  <p className="mx-auto my-3 w-fit rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white">{dayLabel(m.createdAt)}</p>
                )}
                <div className={`mb-1.5 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  {!mine && <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-white/85"><UserAvatar id={m.senderId} name="Teacher" size={22} />Teacher</div>}
                  <div
                    onClick={() => toggle(m.id)}
                    className={`max-w-[82%] break-words rounded-[20px] px-3.5 py-2 shadow-md ${picked.includes(m.id) ? 'ring-4 ring-[#00C8FF]' : ''} ${
                      mine ? 'authaly-bubble-mine rounded-br-md' : 'authaly-bubble-theirs rounded-bl-md'
                    }`}
                  >
                    {m.threadId === ALL_CLIENTS_ID && <Megaphone className="mb-1 h-4 w-4 text-[#0099cc]" aria-label="Sent to everyone" />}
                    {q && (
                      <div className="mb-1 truncate rounded-lg border-l-2 border-[#00C8FF] bg-black/10 px-2 py-1 text-xs">
                        {messageLabel(q)}
                      </div>
                    )}
                    {m.messageType === 'file' ? (
                      <FileBubble m={m} />
                    ) : m.messageType === 'voice' ? (
                      <ChatAudio url={m.audioUrl} seconds={m.durationSeconds} seed={m.id} mine={mine} />
                    ) : (
                      <p className="whitespace-pre-wrap text-[15px] leading-snug">{m.textContent}</p>
                    )}
                    <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">
                      <span>{formatTime(m.createdAt)}</span>
                      {mine && m.status === 'sending' && <span aria-label="Sending">…</span>}
                      {mine && m.status === 'sent' && (m.readAt ? <CheckCheck className="h-3.5 w-3.5" aria-label="Seen" /> : <Check className="h-3.5 w-3.5" aria-label="Sent" />)}
                    </div>
                  </div>
                  {m.status === 'failed' && (
                    <button type="button" onClick={() => void chatEngine.retryMessage(m.id)} className="mt-1 text-xs font-bold text-red-300">
                      Not sent. Tap to retry
                    </button>
                  )}
                </div>
              </React.Fragment>
            );
          })}
          <div ref={endRef} />
        </div>

        <div className="bg-white px-3 py-2">
          {suggestions.length > 0 && !chat.isRecordingVoice && !preview && (
            <div className="mb-2 flex gap-2 overflow-x-auto">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => onDraft(s)} className="shrink-0 rounded-full border border-[#0055FF]/30 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#0055FF]">{s}</button>
              ))}
            </div>
          )}
          {replyTo && (
            <div className="mb-2 flex items-center justify-between rounded-xl border-l-4 border-[#0055FF] bg-[#F1F5F9] px-3 py-1.5 text-xs">
              <span className="truncate">{messageLabel(replyTo)}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X className="h-4 w-4" /></button>
            </div>
          )}

          {chat.isRecordingVoice ? (
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Cancel recording" className={`${round} text-red-600`} onClick={() => chatEngine.cancelVoiceRecording()}><Trash2 className="h-5 w-5" /></button>
              <span role="status" className="flex-1 text-center text-sm font-bold text-red-600">
                {chat.isRecordingPaused ? 'Paused' : '●'} {formatClock(recSeconds)}
              </span>
              <button
                type="button"
                aria-label={chat.isRecordingPaused ? 'Resume recording' : 'Pause recording'}
                className={`${round} bg-[#F1F5F9]`}
                onClick={() => (chat.isRecordingPaused ? chatEngine.resumeVoiceRecording() : chatEngine.pauseVoiceRecording())}
              >
                {chat.isRecordingPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              </button>
              <button type="button" aria-label="Finish recording" className={`${round} bg-[#0055FF] text-white`} onClick={() => void stopForPreview()}><Check className="h-5 w-5" /></button>
            </div>
          ) : preview ? (
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Delete recording" className={`${round} text-red-600`} onClick={() => setPreview(null)}><Trash2 className="h-5 w-5" /></button>
              <audio controls src={preview.url} className="h-11 min-w-0 flex-1">
                <track kind="captions" />
              </audio>
              <button type="button" aria-label="Send voice message" className={`${round} bg-[#0055FF] text-white`} onClick={() => void sendPreview()}><Send className="h-5 w-5" /></button>
            </div>
          ) : (
            <form onSubmit={send} className="flex items-end gap-2">
              <AttachButton disabled={!chat.isChatEnabled} onFile={(f) => chatEngine.sendFile(uid, f)} className={`${round} bg-[#F1F5F9]`} />
              <textarea
                value={draft}
                onChange={(e) => onDraft(e.target.value)}
                rows={1}
                maxLength={4000}
                placeholder="Message"
                aria-label="Message"
                disabled={!chat.isChatEnabled}
                className="max-h-32 min-h-[48px] flex-1 resize-none rounded-3xl bg-[#F1F5F9] px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-[#0055FF]"
              />
              {draft.trim() ? (
                <button type="submit" aria-label="Send" disabled={!chat.isChatEnabled} className={`${round} bg-[#0055FF] text-white`}><Send className="h-5 w-5" /></button>
              ) : (
                <button type="button" aria-label="Record voice message" disabled={!chat.isChatEnabled} onClick={() => void chatEngine.startVoiceRecording()} className={`${round} bg-[#0055FF] text-white`}><Mic className="h-5 w-5" /></button>
              )}
            </form>
          )}
        </div>
        </div>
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
              {id === 'live' && classLive && <span aria-label="Live now" className="absolute -right-1 -top-1 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-red-600" />}
              {id === 'chat' && unread > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
              )}
            </span>
            {site.student.labels[id] ?? label}
          </button>
        ))}
      </nav>
    </div>
  );
};
