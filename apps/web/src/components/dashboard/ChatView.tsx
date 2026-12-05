import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  Mic,
  Square,
  Play,
  Pause,
  Power,
  Search,
  Volume2,
  ArrowLeft,
  Info,
  Users,
  UserCheck,
  CheckCircle2,
} from 'lucide-react';
import {
  ALL_CLIENTS_ID,
  ALL_CLIENTS_LABEL,
  CHAT_ADMIN_ID,
  type ChatEngineState,
  type ChatMessage,
  chatEngine,
} from '../../services/chatService';
import {
  type ClientProfile,
  fetchClientDirectory,
  subscribeToClientDirectory,
} from '../../services/clientDirectoryService';
import NetworkBadge from './NetworkBadge';
import { resolveVoice } from '../../services/voiceStorage';
import ClientProfilePanel from './ClientProfilePanel';

const VoiceMessageBubble: React.FC<{ message: ChatMessage; isAdmin: boolean }> = ({
  message,
  isAdmin,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = async () => {
    if (!message.audioUrl) return;
    if (!audioRef.current) {
      let source: string;
      try {
        source = await resolveVoice(message.audioUrl);
      } catch (e) {
        window.alert(e instanceof Error ? e.message : String(e));
        return;
      }
      audioRef.current = new Audio(source);
      audioRef.current.onended = () => setIsPlaying(false);
    }
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      void audioRef.current.play();
      setIsPlaying(true);
    }
  };

  return (
    <div className="flex items-center gap-3 min-w-[180px] max-w-full">
      <button
        type="button"
        onClick={() => void togglePlay()}
        disabled={!message.audioUrl}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition ${
          isAdmin
            ? 'bg-white/15 hover:bg-white/25 text-white'
            : 'bg-[#06080C] text-white hover:bg-[#1E293B]'
        }`}
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1">
          {[35, 65, 45, 85, 50, 75, 40, 60, 30, 55].map((h, idx) => (
            <span
              key={idx}
              className={`w-1 rounded-full ${isAdmin ? 'bg-[#00C8FF]' : 'bg-[#0055FF]'}`}
              style={{ height: `${Math.max(6, Math.round(h / 4))}px` }}
            />
          ))}
        </div>
        <div
          className={`text-[10px] mt-1 flex items-center gap-1 truncate ${
            isAdmin ? 'text-slate-300' : 'text-[#64748B]'
          }`}
        >
          <Volume2 className="w-3 h-3 shrink-0" />
          <span>Crystal Voice ({message.durationSeconds ?? 1}s · 16 kbps)</span>
        </div>
      </div>
    </div>
  );
};

export const ChatView: React.FC = () => {
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>(() =>
    chatEngine.getActiveRecipient()
  );
  const [chatMode, setChatMode] = useState<'all' | 'direct'>(() =>
    chatEngine.getActiveRecipient() === ALL_CLIENTS_ID ? 'all' : 'direct'
  );
  const [chatState, setChatState] = useState<ChatEngineState>({
    isChatEnabled: true,
    messages: [],
    typingUsers: {},
    isRecordingVoice: false,
  });
  const [draftText, setDraftText] = useState<string>(() =>
    chatEngine.getDraft(chatEngine.getActiveRecipient())
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voicePreview, setVoicePreview] = useState<{
    note: NonNullable<Awaited<ReturnType<typeof chatEngine.stopVoiceRecordingForPreview>>>;
    url: string;
    to: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (voicePreview) URL.revokeObjectURL(voicePreview.url);
    };
  }, [voicePreview]);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchClientDirectory().then(setClients, (e: Error) => console.warn('[authaly:directory]', e.message));
    const unsubDirectory = subscribeToClientDirectory((list) => {
      setClients(list);
    });
    void chatEngine.connect();
    const unsubChat = chatEngine.subscribe((next) => {
      setChatState(next);
    });
    return () => {
      unsubDirectory();
      unsubChat();
    };
  }, []);

  // Load saved draft whenever selected recipient changes
  useEffect(() => {
    chatEngine.setActiveRecipient(selectedRecipientId);
    setDraftText(chatEngine.getDraft(selectedRecipientId));
    if (selectedRecipientId === ALL_CLIENTS_ID) {
      setShowProfileDrawer(false);
    }
  }, [selectedRecipientId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatState.messages.length, selectedRecipientId]);

  useEffect(() => {
    if (!chatState.isRecordingVoice) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds(chatEngine.getRecordingSeconds());
    }, 1000);
    return () => clearInterval(timer);
  }, [chatState.isRecordingVoice]);

  const handleSelectAllClients = () => {
    setChatMode('all');
    setSelectedRecipientId(ALL_CLIENTS_ID);
    setMobileShowThread(true);
  };

  const handleSelectDirectMode = () => {
    setChatMode('direct');
    if (selectedRecipientId === ALL_CLIENTS_ID && clients.length > 0) {
      setSelectedRecipientId(clients[0].id);
    }
  };

  const handleSelectClient = (clientId: string) => {
    setChatMode('direct');
    setSelectedRecipientId(clientId);
    setMobileShowThread(true);
  };

  const handleDraftChange = (value: string) => {
    setDraftText(value);
    chatEngine.setDraft(selectedRecipientId, value);
    void chatEngine.broadcastTyping(selectedRecipientId);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim() || !selectedRecipientId) return;
    const textToSend = draftText;
    setDraftText('');
    await chatEngine.sendTextMessage(selectedRecipientId, textToSend);
  };

  const handleVoiceToggle = async () => {
    if (!selectedRecipientId) return;
    if (chatState.isRecordingVoice) {
      const note = await chatEngine.stopVoiceRecordingForPreview();
      // The recipient is fixed here, so switching chats cannot misdirect the note.
      if (note) setVoicePreview({ note, url: URL.createObjectURL(note.blob), to: selectedRecipientId });
    } else {
      await chatEngine.startVoiceRecording();
    }
  };

  const selectedClient =
    selectedRecipientId !== ALL_CLIENTS_ID
      ? clients.find((c) => c.id === selectedRecipientId) ?? null
      : null;

  const conversation = selectedRecipientId ? chatEngine.getConversation(selectedRecipientId) : [];

  const filteredClients = clients.filter(
    (c) =>
      c.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getLastMessagePreview = (targetId: string): string => {
    const msgs = chatEngine.getConversation(targetId);
    if (msgs.length === 0) return 'No messages yet';
    const last = msgs[msgs.length - 1];
    if (last.messageType === 'voice') return 'Voice note (16 kbps Opus)';
    return last.textContent ?? '';
  };

  return (
    <div className="flex flex-col space-y-4 w-full min-w-0">
      {chatState.lastError && (
        <div role="alert" className="rounded-xl bg-red-50 text-red-800 text-sm px-3 py-2">
          {chatState.lastError}
        </div>
      )}
      {/* Top Mode Selection Bar: Chat with All Clients OR Select Individual Client */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-3 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-[#0A0D14] truncate">
            Live Chat Routing Mode
          </h2>
          <p className="text-xs text-[#64748B] truncate">
            Choose to broadcast to all clients simultaneously or converse 1-on-1 with a specific client
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSelectAllClients}
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              selectedRecipientId === ALL_CLIENTS_ID
                ? 'bg-[#06080C] text-white shadow-sm'
                : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
            }`}
          >
            <Users className="w-4 h-4 text-[#00C8FF] shrink-0" />
            <span className="truncate">Chat with All Clients</span>
          </button>

          <button
            type="button"
            onClick={handleSelectDirectMode}
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              chatMode === 'direct' && selectedRecipientId !== ALL_CLIENTS_ID
                ? 'bg-[#06080C] text-white shadow-sm'
                : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
            }`}
          >
            <UserCheck className="w-4 h-4 text-[#0055FF] shrink-0" />
            <span className="truncate">Select Client to Chat</span>
          </button>
        </div>
      </div>

      {/* Main Responsive Non-Overlapping Chat Workspace */}
      <div className="relative bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col lg:grid lg:grid-cols-12 h-[calc(100dvh-14.5rem)] min-h-[500px] max-h-[780px] w-full min-w-0">
        {/* Left Roster Column */}
        <div
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E2E8F0] flex flex-col h-full min-h-0 min-w-0 ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-[#E2E8F0] space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#0A0D14] truncate">
                  Channels & Client Roster
                </h3>
                <p className="text-[11px] text-[#64748B] truncate">
                  Drafts & messages auto-saved
                </p>
              </div>
              <button
                type="button"
                onClick={() => void chatEngine.toggleChatEnabled()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition shrink-0 ${
                  chatState.isChatEnabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {chatState.isChatEnabled ? 'Chat ON' : 'Chat OFF'}
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client name or email..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0A0D14] focus:outline-none focus:border-[#0055FF]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-[#E2E8F0] min-h-0">
            {/* Pinned Global Broadcast Channel: Chat with All Clients */}
            <button
              type="button"
              onClick={handleSelectAllClients}
              className={`w-full text-left p-4 transition flex items-start justify-between gap-3 ${
                selectedRecipientId === ALL_CLIENTS_ID
                  ? 'bg-[#F0F7FF] border-l-4 border-l-[#0055FF]'
                  : 'hover:bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#06080C] text-[#00C8FF] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0A0D14] truncate">
                    {ALL_CLIENTS_LABEL}
                  </div>
                  <div className="text-xs text-[#64748B] truncate mt-0.5">
                    {getLastMessagePreview(ALL_CLIENTS_ID)}
                  </div>
                  {chatEngine.getDraft(ALL_CLIENTS_ID) && (
                    <span className="inline-block mt-1 text-[10px] font-semibold text-[#0055FF] bg-blue-50 px-2 py-0.5 rounded-md">
                      Draft saved
                    </span>
                  )}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#06080C] text-white shrink-0">
                ALL
              </span>
            </button>

            {/* Individual Registered Clients */}
            {filteredClients.map((client) => {
              const isSelected = client.id === selectedRecipientId;
              const isTyping = Boolean(chatState.typingUsers[client.id]);
              const hasDraft = Boolean(chatEngine.getDraft(client.id));

              return (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => handleSelectClient(client.id)}
                  className={`w-full text-left p-4 transition flex items-start justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#F0F7FF] border-l-4 border-l-[#0055FF]'
                      : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="relative w-10 h-10 rounded-full bg-[#06080C] text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {client.fullName
                        .split(' ')
                        .map((n) => n[0])
                        .join('')
                        .slice(0, 2)}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                          client.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0A0D14] truncate">
                        {client.fullName}
                      </div>
                      <div className="text-xs text-[#64748B] truncate mt-0.5">
                        {isTyping ? (
                          <span className="text-[#0055FF] font-medium">Typing...</span>
                        ) : (
                          getLastMessagePreview(client.id)
                        )}
                      </div>
                      {hasDraft && (
                        <span className="inline-block mt-1 text-[10px] font-semibold text-[#0055FF] bg-blue-50 px-2 py-0.5 rounded-md">
                          Draft saved
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <NetworkBadge quality={client.networkQuality} />
                  </div>
                </button>
              );
            })}

            {filteredClients.length === 0 && (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No individual clients registered yet. Use{' '}
                <span className="font-semibold text-[#0A0D14]">All Clients (Global Broadcast)</span>{' '}
                above, or wait for clients to join.
              </div>
            )}
          </div>
        </div>

        {/* Right Conversation Column */}
        <div
          className={`lg:col-span-8 flex flex-col h-full min-h-0 min-w-0 bg-[#F8FAFC] ${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Sticky Non-Overlapping Conversation Header */}
          <div className="px-4 py-3 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowThread(false)}
                className="lg:hidden p-2 rounded-xl border border-[#E2E8F0] text-[#0A0D14] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              {selectedRecipientId === ALL_CLIENTS_ID ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#06080C] text-[#00C8FF] flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0A0D14] truncate">
                      {ALL_CLIENTS_LABEL}
                    </div>
                    <div className="text-xs text-[#64748B] truncate">
                      Every message & voice note here is delivered to all clients
                    </div>
                  </div>
                </div>
              ) : selectedClient ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#06080C] text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {selectedClient.fullName
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .slice(0, 2)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0A0D14] truncate">
                      {selectedClient.fullName}
                    </div>
                    <div className="text-xs text-[#64748B] truncate">
                      {selectedClient.email} · {selectedClient.listeningMinutes}m audio
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-sm font-semibold text-[#64748B] truncate">
                  Select a client from the roster or switch to All Clients
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Persistent Sync
              </span>

              {selectedClient && (
                <>
                  <div className="hidden md:block">
                    <NetworkBadge quality={selectedClient.networkQuality} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowProfileDrawer((prev) => !prev)}
                    className={`p-2 rounded-xl border transition ${
                      showProfileDrawer
                        ? 'bg-[#06080C] text-white border-[#06080C]'
                        : 'bg-[#F8FAFC] text-[#0A0D14] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                    title="Inspect Client Profile"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Scrollable Message Stream */}
          <div className="authaly-chat-bg flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 min-h-0">
            {conversation.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-[#64748B] px-4">
                <MessageSquare className="w-8 h-8 text-[#94A3B8] mb-2" />
                <p className="text-sm font-semibold text-white">
                  {selectedRecipientId === ALL_CLIENTS_ID
                    ? 'Global Client Broadcast Channel Ready'
                    : selectedClient
                    ? `Direct Channel with ${selectedClient.fullName}`
                    : 'Select a Client or All Clients'}
                </p>
                <p className="text-xs max-w-sm mt-1">
                  Messages and 16 kbps Crystal Voice notes sent here remain permanently saved even if you leave the page or close the app.
                </p>
              </div>
            ) : (
              conversation.map((msg) => {
                const isAdmin = msg.senderId === CHAT_ADMIN_ID;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isAdmin ? 'justify-end' : 'justify-start'} w-full`}
                  >
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 shadow-sm break-words ${
                        isAdmin
                          ? 'bg-[#0055FF] text-white rounded-br-sm'
                          : 'bg-white text-[#0A0D14] border border-[#E2E8F0] rounded-bl-sm'
                      }`}
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wider opacity-70 mb-1">
                        {msg.senderName}
                      </div>
                      {msg.messageType === 'voice' ? (
                        <VoiceMessageBubble message={msg} isAdmin={isAdmin} />
                      ) : (
                        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                          {msg.textContent}
                        </p>
                      )}
                      <div
                        className={`text-[10px] mt-1.5 text-right ${
                          isAdmin ? 'text-slate-400' : 'text-[#94A3B8]'
                        }`}
                      >
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {chatState.isRecordingVoice && (
            <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] bg-white px-3 pt-2 text-xs font-semibold">
              <span className="mr-auto text-red-600" role="status">{chatState.isRecordingPaused ? 'Paused' : 'Recording'}</span>
              <button type="button" className="rounded-lg border px-3 py-2" onClick={() => (chatState.isRecordingPaused ? chatEngine.resumeVoiceRecording() : chatEngine.pauseVoiceRecording())}>
                {chatState.isRecordingPaused ? 'Resume' : 'Pause'}
              </button>
              <button type="button" className="rounded-lg border px-3 py-2 text-red-600" onClick={() => chatEngine.cancelVoiceRecording()}>Discard</button>
            </div>
          )}
          {voicePreview && (
            <div className="space-y-2 border-t border-[#E2E8F0] bg-white p-3 text-xs font-semibold">
              <p>Review before sending{voicePreview.to !== selectedRecipientId ? ' (for the chat where you recorded it)' : ''}</p>
              <audio controls src={voicePreview.url} className="h-10 w-full">
                <track kind="captions" />
              </audio>
              <div className="flex justify-end gap-2">
                <button type="button" className="rounded-lg border px-3 py-2 text-red-600" onClick={() => setVoicePreview(null)}>Delete</button>
                <button
                  type="button"
                  className="rounded-lg bg-[#0055FF] px-3 py-2 text-white"
                  onClick={() => {
                    const { note, to } = voicePreview;
                    setVoicePreview(null);
                    void chatEngine.sendVoiceNote(to, note);
                  }}
                >
                  Send voice message
                </button>
              </div>
            </div>
          )}

          {/* Sticky Bottom Composer — Never Overlaps */}
          <form
            onSubmit={(e) => void handleSendText(e)}
            className="p-3 bg-white border-t border-[#E2E8F0] flex items-center gap-2 shrink-0 min-w-0"
          >
            <button
              type="button"
              onClick={() => void handleVoiceToggle()}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition shrink-0 ${
                chatState.isRecordingVoice
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-[#F8FAFC] text-[#0A0D14] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
              }`}
              title="Record Crystal Voice Note"
            >
              {chatState.isRecordingVoice ? (
                <>
                  <Square className="w-4 h-4" />
                  <span>Review ({recordingSeconds}s)</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-[#0055FF]" />
                  <span className="hidden sm:inline">Voice</span>
                </>
              )}
            </button>

            <input
              type="text"
              value={draftText}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder={
                selectedRecipientId === ALL_CLIENTS_ID
                  ? 'Type message to ALL clients (auto-saved if you exit)...'
                  : selectedClient
                  ? `Message ${selectedClient.fullName} (auto-saved if you exit)...`
                  : 'Type a message (auto-saved)...'
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0A0D14] focus:outline-none focus:border-[#0055FF]"
            />

            <button
              type="submit"
              disabled={!draftText.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#06080C] text-white hover:bg-[#1E293B] disabled:opacity-40 transition shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>

        {/* Slide-Over Client Profile Inspector */}
        {showProfileDrawer && selectedClient && (
          <ClientProfilePanel
            client={selectedClient}
            onClose={() => setShowProfileDrawer(false)}
          />
        )}
      </div>
    </div>
  );
};

export default ChatView;
