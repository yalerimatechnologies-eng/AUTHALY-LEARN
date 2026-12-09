import { confirmDialog } from '../../services/dialog';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Check, CheckCheck, Info, ListChecks, Mic, Pause, Play, Power, Search, Send, Trash2, Users, X,
} from 'lucide-react';
import {
  ALL_CLIENTS_ID, CHAT_ADMIN_ID, type ChatEngineState, type ChatMessage, chatEngine,
} from '../../services/chatService';
import { type ClientProfile, fetchClientDirectory, subscribeToClientDirectory } from '../../services/clientDirectoryService';
import type { RecordedVoiceNote } from '../../services/voiceNoteService';
import { quickReplies } from '../../services/quickReplies';
import ClientProfilePanel from './ClientProfilePanel';
import { ChatManager } from './ChatManager';
import { RowsSkeleton } from './SkeletonLoader';
import { ChatAudio } from '../ChatAudio';
import { AttachButton, FileBubble, messageLabel } from '../ChatAttach';

const initials = (name: string) => name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const preview = messageLabel;
function dayLabel(iso: string): string {
  const day = new Date(iso).toDateString();
  if (day === new Date().toDateString()) return 'Today';
  if (day === new Date(Date.now() - 86400000).toDateString()) return 'Yesterday';
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}
const round = 'lg-btn flex h-12 w-12 shrink-0 items-center justify-center rounded-full disabled:opacity-40';

export const ChatView: React.FC = () => {
  const [clients, setClients] = useState<ClientProfile[] | null>(null);
  const [to, setTo] = useState(() => chatEngine.getActiveRecipient());
  const [open, setOpen] = useState(() => chatEngine.getActiveRecipient() !== ALL_CLIENTS_ID);
  const [chat, setChat] = useState<ChatEngineState>({ isChatEnabled: true, messages: [], typingUsers: {}, isRecordingVoice: false });
  const [draft, setDraft] = useState(() => chatEngine.getDraft(chatEngine.getActiveRecipient()));
  const [search, setSearch] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState<{ note: RecordedVoiceNote; url: string; to: string } | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [profile, setProfile] = useState(false);
  const [managing, setManaging] = useState(false);
  const recordingFor = useRef('');
  const end = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchClientDirectory().then(setClients, (e: Error) => {
      console.warn('[authaly:directory]', e.message);
      setClients([]);
    });
    const stopDirectory = subscribeToClientDirectory(setClients);
    void chatEngine.connect();
    const stopChat = chatEngine.subscribe(setChat);
    return () => {
      stopDirectory();
      stopChat();
      chatEngine.cancelVoiceRecording();
    };
  }, []);

  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  useEffect(() => {
    chatEngine.setActiveRecipient(to);
    setDraft(chatEngine.getDraft(to));
    setReplyTo(null);
    setPicked([]);
    setProfile(false);
  }, [to]);

  const conversation = chatEngine.getConversation(to);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [conversation.length, to, open]);

  useEffect(() => {
    setSeconds(0);
    if (!chat.isRecordingVoice) return undefined;
    const timer = window.setInterval(() => setSeconds(chatEngine.getRecordingSeconds()), 500);
    return () => window.clearInterval(timer);
  }, [chat.isRecordingVoice]);

  const client = clients?.find((c) => c.id === to) ?? null;
  const name = to === ALL_CLIENTS_ID ? 'All students' : client?.fullName ?? 'Student';
  const typing = Boolean(chat.typingUsers[to]);
  const speaking = Boolean(chat.recordingUsers?.[to]);
  const last = conversation[conversation.length - 1];
  const suggestions = last && last.senderId !== CHAT_ADMIN_ID && !draft && !replyTo
    ? quickReplies({ text: last.messageType === 'text' ? last.textContent : undefined, voice: last.messageType === 'voice' }, 'teacher')
    : [];

  const pickedMessages = conversation.filter((m) => picked.includes(m.id));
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
    if (!(await confirmDialog({ title: 'Delete these messages?', message: `Permanently delete ${picked.length} message(s) for everyone?`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    const ids = picked;
    setPicked([]);
    void chatEngine.deleteMessages(ids);
  };

  const choose = (id: string) => {
    if (chat.isRecordingVoice) chatEngine.cancelVoiceRecording();
    setTo(id);
    setOpen(true);
  };

  const write = (value: string) => {
    setDraft(value);
    chatEngine.setDraft(to, value);
    void chatEngine.broadcastTyping(to);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const text = draft;
    const reply = replyTo?.id;
    setDraft('');
    setReplyTo(null);
    void chatEngine.sendTextMessage(to, text, reply);
  };

  const record = () => {
    recordingFor.current = to;
    setTake(null);
    void chatEngine.startVoiceRecording();
  };

  const finish = async () => {
    const note = await chatEngine.stopVoiceRecordingForPreview();
    if (note) setTake({ note, url: URL.createObjectURL(note.blob), to: recordingFor.current });
  };

  const sendTake = () => {
    if (!take) return;
    const { note, to: recipient } = take;
    setTake(null);
    void chatEngine.sendVoiceNote(recipient, note);
  };

  const rows = [
    { id: ALL_CLIENTS_ID, fullName: 'All students', email: '', isOnline: false },
    ...(clients ?? []).filter((c) => `${c.fullName} ${c.email}`.toLowerCase().includes(search.toLowerCase())),
  ];

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      {chat.lastError && (
        <div role="alert" className="flex items-center justify-between rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
          {chat.lastError}
          <button type="button" aria-label="Dismiss" onClick={() => chatEngine.clearError()}><X className="h-4 w-4" /></button>
        </div>
      )}
      {managing && <ChatManager clients={clients ?? []} onClose={() => setManaging(false)} />}

      <div className="relative flex h-[calc(100dvh-12rem)] min-h-[480px] overflow-hidden rounded-3xl bg-white shadow-lg">
        <aside className="flex min-h-0 w-full flex-col">
          <div className="flex items-center gap-2 p-3">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input aria-label="Search students" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="w-full rounded-full bg-[#F1F5F9] py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0055FF]" />
            </div>
            <button type="button" aria-label="Manage chats" onClick={() => setManaging(!managing)} className="rounded-full bg-[#F1F5F9] p-2.5"><ListChecks className="h-5 w-5 text-[#0055FF]" /></button>
            <button type="button" aria-label={chat.isChatEnabled ? 'Chat is on. Turn off' : 'Chat is off. Turn on'} onClick={() => void chatEngine.toggleChatEnabled()} className={`rounded-full p-2.5 ${chat.isChatEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}><Power className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {clients === null ? <RowsSkeleton /> : rows.map((c) => {
              const unread = chat.unreadByThread?.[c.id] ?? 0;
              return (
                <button key={c.id} type="button" onClick={() => choose(c.id)} className={`flex w-full items-center gap-3 px-3 py-3 text-left ${c.id === to ? 'bg-blue-50' : 'hover:bg-[#F8FAFC]'}`}>
                  <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0055FF] to-[#06122b] text-xs font-bold text-white">
                    {c.id === ALL_CLIENTS_ID ? <Users className="h-5 w-5" /> : initials(c.fullName)}
                    {c.isOnline && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{c.fullName}</span>
                    <span className="block truncate text-xs text-slate-500">{chat.typingUsers[c.id] ? 'typing…' : preview(chatEngine.getConversation(c.id).slice(-1)[0])}</span>
                  </span>
                  {unread > 0 && <span className="rounded-full bg-[#0055FF] px-2 py-0.5 text-[10px] font-bold text-white">{unread}</span>}
                </button>
              );
            })}
          </div>
        </aside>

        <section className={`${open ? 'fixed inset-0 z-50 flex' : 'hidden'} min-h-0 min-w-0 flex-col bg-white`}>
          {picked.length > 0 ? (
            <header className="flex items-center gap-1 border-b border-[#E2E8F0] px-2 py-2">
              <button type="button" aria-label="Cancel selection" className="p-2" onClick={() => setPicked([])}><X className="h-5 w-5" /></button>
              <span className="flex-1 text-sm font-bold">{picked.length} selected</span>
            <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold text-[#0055FF]" onClick={() => setPicked(picked.length === conversation.length ? [] : conversation.map((m) => m.id))}>{picked.length === conversation.length ? 'Clear' : 'Select all'}</button>
              {picked.length === 1 && pickedMessages[0]?.status === 'sent' && <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold" onClick={() => { setReplyTo(pickedMessages[0]); setPicked([]); }}>Reply</button>}
              {pickedMessages.some((m) => m.textContent) && <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold" onClick={() => void copyPicked()}>{copied ? 'Copied' : 'Copy'}</button>}
              <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold text-red-600" onClick={deletePicked}>Delete</button>
            </header>
          ) : (
          <header className="flex items-center gap-3 border-b border-[#E2E8F0] px-3 py-2">
              <button type="button" aria-label="Back to chats" onClick={() => setOpen(false)} className="p-2"><ArrowLeft className="h-5 w-5" /></button>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold">{name}</h2>
                {(typing || speaking) && <p role="status" className="text-xs text-[#0055FF]">{speaking ? 'recording audio…' : 'typing…'}</p>}
              </div>
              {client && <button type="button" aria-label="Student details" onClick={() => setProfile(!profile)} className="p-2"><Info className="h-5 w-5" /></button>}
            </header>
          )}

          <div className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto px-3 py-3" aria-live="polite">
            {conversation.length === 0 && (chat.connection === 'connecting' ? <RowsSkeleton rows={4} /> : <p className="py-16 text-center text-sm text-white/80">No messages yet</p>)}
            {conversation.map((m, i) => {
              const mine = m.senderId === CHAT_ADMIN_ID;
              const quoted = m.replyToId ? chat.messages.find((x) => x.id === m.replyToId) : undefined;
              const newDay = i === 0 || new Date(conversation[i - 1].createdAt).toDateString() !== new Date(m.createdAt).toDateString();
              return (
                <React.Fragment key={m.id}>
                  {newDay && <p className="mx-auto my-3 w-fit rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white">{dayLabel(m.createdAt)}</p>}
                  <div className={`mb-1.5 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div onClick={() => toggle(m.id)} className={`max-w-[82%] break-words rounded-[20px] px-3.5 py-2 shadow-md ${picked.includes(m.id) ? 'ring-4 ring-[#00C8FF]' : ''} ${mine ? 'authaly-bubble-mine rounded-br-md' : 'authaly-bubble-theirs rounded-bl-md'}`}>
                      {quoted && <div className="mb-1 truncate rounded-lg border-l-2 border-[#00C8FF] bg-black/10 px-2 py-1 text-xs">{preview(quoted)}</div>}
                      {m.messageType === 'file' ? <FileBubble m={m} /> : m.messageType === 'voice' ? <ChatAudio url={m.audioUrl} seconds={m.durationSeconds} seed={m.id} mine={mine} /> : <p className="whitespace-pre-wrap text-[15px] leading-snug">{m.textContent}</p>}
                      <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">
                        <span>{time(m.createdAt)}</span>
                        {mine && m.status === 'sending' && <span aria-label="Sending">…</span>}
                        {mine && m.status === 'sent' && (m.readAt ? <CheckCheck className="h-3.5 w-3.5" aria-label="Seen" /> : <Check className="h-3.5 w-3.5" aria-label="Sent" />)}
                      </div>
                    </div>
                    {m.status === 'failed' && <button type="button" onClick={() => void chatEngine.retryMessage(m.id)} className="mt-1 text-xs font-bold text-red-300">Not sent. Tap to retry</button>}
                  </div>
                </React.Fragment>
              );
            })}
            <div ref={end} />
          </div>

          <div className="bg-white px-3 py-2">
            {suggestions.length > 0 && !chat.isRecordingVoice && !take && (
              <div className="mb-2 flex gap-2 overflow-x-auto">
                {suggestions.map((s) => <button key={s} type="button" onClick={() => write(s)} className="shrink-0 rounded-full border border-[#0055FF]/30 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#0055FF]">{s}</button>)}
              </div>
            )}
            {replyTo && (
              <div className="mb-2 flex items-center justify-between rounded-xl border-l-4 border-[#0055FF] bg-[#F1F5F9] px-3 py-1.5 text-xs">
                <span className="truncate">{preview(replyTo)}</span>
                <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><X className="h-4 w-4" /></button>
              </div>
            )}
            {chat.isRecordingVoice ? (
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Cancel recording" className={`${round} text-red-600`} onClick={() => chatEngine.cancelVoiceRecording()}><Trash2 className="h-5 w-5" /></button>
                <span role="status" className="flex-1 text-center text-sm font-bold text-red-600">{chat.isRecordingPaused ? 'Paused' : '●'} {clock(seconds)}</span>
                <button type="button" aria-label={chat.isRecordingPaused ? 'Resume recording' : 'Pause recording'} className={`${round} bg-[#F1F5F9]`} onClick={() => (chat.isRecordingPaused ? chatEngine.resumeVoiceRecording() : chatEngine.pauseVoiceRecording())}>
                  {chat.isRecordingPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
                <button type="button" aria-label="Finish recording" className={`${round} bg-[#0055FF] text-white`} onClick={() => void finish()}><Check className="h-5 w-5" /></button>
              </div>
            ) : take && take.to === to ? (
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Delete recording" className={`${round} text-red-600`} onClick={() => setTake(null)}><Trash2 className="h-5 w-5" /></button>
                <div className="min-w-0 flex-1"><ChatAudio url={take.url} seconds={take.note.durationSeconds} seed="preview" /></div>
                <button type="button" aria-label="Send voice message" className={`${round} bg-[#0055FF] text-white`} onClick={sendTake}><Send className="h-5 w-5" /></button>
              </div>
            ) : (
              <form onSubmit={submit} className="flex items-end gap-2">
                <AttachButton onFile={(f) => chatEngine.sendFile(to, f)} className={`${round} bg-[#F1F5F9]`} />
                <textarea value={draft} onChange={(e) => write(e.target.value)} rows={1} maxLength={4000} placeholder="Message" aria-label="Message" className="max-h-32 min-h-[48px] min-w-0 flex-1 resize-none rounded-3xl bg-[#F1F5F9] px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-[#0055FF]" />
                {draft.trim() ? (
                  <button type="submit" aria-label="Send" className={`${round} bg-[#0055FF] text-white`}><Send className="h-5 w-5" /></button>
                ) : (
                  <button type="button" aria-label="Record voice message" className={`${round} bg-[#0055FF] text-white`} onClick={record}><Mic className="h-5 w-5" /></button>
                )}
              </form>
            )}
          </div>
          {profile && client && <ClientProfilePanel client={client} onClose={() => setProfile(false)} />}
        </section>
      </div>
    </div>
  );
};

export default ChatView;
