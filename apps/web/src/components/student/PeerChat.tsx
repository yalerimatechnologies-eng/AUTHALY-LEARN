import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Send, Users, WifiOff } from 'lucide-react';
import { UserAvatar } from '../Avatar';
import {
  classmates, flushOutbox, listenPing, myPeerGroups, myThreads, openDm, openGroup, peerMessages, peerStatus, sendPeer,
  type Classmate, type PeerGroup, type PeerMessage, type PeerStatus, type PeerThread,
} from '../../services/peerChat';

type Tab = 'chats' | 'people' | 'groups';
interface Open { id: string; name: string; kind: 'dm' | 'group'; otherId?: string | null }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

// Students chatting with each other and in their groups. Works from what the phone remembered when there is no internet.
export const PeerChat: React.FC<{ userId: string; onClose: () => void }> = ({ userId, onClose }) => {
  const [tab, setTab] = useState<Tab>('chats');
  const [status, setStatus] = useState<PeerStatus>({ dm: true, group: true, blocked: false, screenShare: false });
  const [threads, setThreads] = useState<PeerThread[]>([]);
  const [people, setPeople] = useState<Classmate[]>([]);
  const [groups, setGroups] = useState<PeerGroup[]>([]);
  const [offline, setOffline] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [msgs, setMsgs] = useState<PeerMessage[]>([]);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const current = useRef<string | null>(null);

  const loadLists = useCallback(async () => {
    const [s, t, p, g] = await Promise.all([peerStatus(), myThreads(), classmates(), myPeerGroups()]);
    setStatus(s.data); setThreads(t.data); setPeople(p.data); setGroups(g.data);
    setOffline(s.offline || t.offline);
  }, []);
  const loadThread = useCallback(async (id: string) => {
    const r = await peerMessages(id);
    if (current.current === id) { setMsgs(r.data); setOffline(r.offline); }
  }, []);

  useEffect(() => { void loadLists(); const t = window.setInterval(() => { void loadLists(); }, 15000); return () => window.clearInterval(t); }, [loadLists]);
  useEffect(() => {
    current.current = open?.id ?? null;
    if (!open) return undefined;
    void loadThread(open.id);
    const t = window.setInterval(() => { void loadThread(open.id); }, 4000);
    const off = listenPing((id) => { if (id === open.id) void loadThread(id); });
    const back = () => { void flushOutbox().then(() => loadThread(open.id)); };
    window.addEventListener('online', back);
    return () => { window.clearInterval(t); off(); window.removeEventListener('online', back); };
  }, [open, loadThread]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, open]);

  const start = async (kind: 'dm' | 'group', id: string, name: string) => {
    setProblem('');
    try {
      const threadId = kind === 'dm' ? await openDm(id) : await openGroup(id);
      setMsgs([]); setOpen({ id: threadId, name, kind, otherId: kind === 'dm' ? id : null });
    } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not open this chat.'); }
  };
  const send = async () => {
    if (!open || !text.trim()) return;
    const body = text; setText(''); setProblem('');
    try { await sendPeer(open.id, userId, body); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not send.'); setText(body); }
    void loadThread(open.id); void loadLists();
  };

  const closed = open ? (open.kind === 'dm' ? !status.dm : !status.group) : false;

  if (open) {
    return (
      <div className="fixed inset-0 z-50 mx-auto flex max-w-2xl flex-col bg-[#F8FAFC]" style={{ height: '100dvh' }}>
        <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-white px-2 py-2">
          <button type="button" aria-label="Back" className="p-2" onClick={() => { setOpen(null); void loadLists(); }}><ArrowLeft className="h-5 w-5" /></button>
          {open.kind === 'dm' && open.otherId ? <UserAvatar id={open.otherId} name={open.name} size={40} /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-[#0055FF] text-white"><Users className="h-5 w-5" /></span>}
          <h1 className="min-w-0 flex-1 truncate text-sm font-bold">{open.name}</h1>
        </div>
        {offline && <div role="status" className="flex items-center gap-2 bg-slate-100 px-4 py-2 text-xs text-slate-600"><WifiOff className="h-4 w-4" /> No internet. You can read old messages. New ones wait and send when you are back online.</div>}
        {closed && <div role="status" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">{open.kind === 'dm' ? 'Chatting between students' : 'Group chat'} is closed by the administrator for now.</div>}
        <div className="authaly-chat-bg flex-1 space-y-2 overflow-y-auto px-3 py-3">
          {msgs.length === 0 && <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say salaam.</p>}
          {msgs.map((m) => {
            const mine = m.senderId === userId;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'} gap-2`}>
                {!mine && <UserAvatar id={m.senderId} name={m.senderName ?? 'Student'} size={30} />}
                <div className={`max-w-[78%] ${mine ? 'authaly-bubble-mine' : 'authaly-bubble-theirs'}`}>
                  {!mine && open.kind === 'group' && <p className="text-[11px] font-bold text-[#0055FF]">{m.senderName ?? 'Student'}</p>}
                  <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                  <p className="mt-0.5 text-right text-[10px] opacity-70">{m.waiting ? 'waiting for internet' : when(m.createdAt)}</p>
                </div>
              </div>
            );
          })}
          <div ref={bottom} />
        </div>
        {problem && <p role="alert" className="bg-red-50 px-4 py-2 text-sm text-red-800">{problem}</p>}
        <form className="flex items-end gap-2 border-t border-[#E2E8F0] bg-white p-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000} disabled={closed} placeholder={closed ? 'Chat is closed' : 'Write a message'} aria-label="Message"
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-[#E2E8F0] px-3 py-2.5 text-base" />
          <button type="submit" disabled={closed || !text.trim()} aria-label="Send" className="grid h-11 w-11 place-items-center rounded-full bg-[#0055FF] text-white disabled:opacity-40"><Send className="h-5 w-5" /></button>
        </form>
      </div>
    );
  }

  const shownPeople = people.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="fixed inset-0 z-50 mx-auto flex max-w-2xl flex-col bg-[#F8FAFC]" style={{ height: '100dvh' }}>
      <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-white px-2 py-2">
        <button type="button" aria-label="Back" className="p-2" onClick={onClose}><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-base font-bold">Classmates and groups</h1>
      </div>
      {offline && <div role="status" className="flex items-center gap-2 bg-slate-100 px-4 py-2 text-xs text-slate-600"><WifiOff className="h-4 w-4" /> No internet. Showing what your phone remembers.</div>}
      {status.blocked && <div role="status" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">The administrator has turned off student chat for you.</div>}
      {!status.blocked && !status.dm && !status.group && <div role="status" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-800">Student and group chat are closed by the administrator for now.</div>}
      <div className="flex gap-2 p-3">
        {(['chats', 'people', 'groups'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${tab === t ? 'bg-[#0055FF] text-white' : 'bg-white text-slate-600'}`}>
            {t === 'chats' ? 'Chats' : t === 'people' ? 'Classmates' : 'Groups'}
          </button>
        ))}
      </div>
      {problem && <p role="alert" className="mx-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-800">{problem}</p>}
      <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-6">
        {tab === 'chats' && (threads.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No chats yet. Pick a classmate or a group.</p> : threads.map((t) => (
          <button key={t.id} type="button" onClick={() => setOpen({ id: t.id, name: t.name ?? 'Chat', kind: t.kind, otherId: t.otherId })} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left">
            {t.kind === 'dm' && t.otherId ? <UserAvatar id={t.otherId} name={t.name ?? 'Student'} size={44} /> : <span className="grid h-11 w-11 place-items-center rounded-full bg-[#0055FF] text-white"><Users className="h-5 w-5" /></span>}
            <span className="min-w-0 flex-1"><span className="block truncate font-bold">{t.name ?? 'Chat'}</span><span className="block truncate text-sm text-slate-500">{t.last ?? 'No messages yet'}</span></span>
            <span className="text-xs text-slate-400">{when(t.lastAt)}</span>
          </button>
        )))}
        {tab === 'people' && (<>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search classmates" aria-label="Search classmates" className="w-full border border-[#E2E8F0] px-3" />
          {!status.dm && <p className="text-sm text-amber-800">Chatting between students is closed for now.</p>}
          {shownPeople.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No classmates to show.</p>}
          {shownPeople.map((p) => (
            <button key={p.id} type="button" disabled={!status.dm} onClick={() => void start('dm', p.id, p.name)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left disabled:opacity-50">
              <UserAvatar id={p.id} name={p.name} size={44} /><span className="font-bold">{p.name}</span>
            </button>
          ))}
        </>)}
        {tab === 'groups' && (groups.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">You are not in a group yet.</p> : groups.map((g) => (
          <button key={g.id} type="button" disabled={!status.group || !g.open} onClick={() => void start('group', g.id, g.name)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left disabled:opacity-50">
            <span className="grid h-11 w-11 place-items-center rounded-full text-white" style={{ background: g.color }}><Users className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate font-bold">{g.name}</span><span className="block text-sm text-slate-500">{g.count} students{!g.open || !status.group ? ' · chat closed' : ''}</span></span>
          </button>
        )))}
      </div>
    </div>
  );
};

// The small button for the chat header. It opens the whole screen and closes it again.
export const PeerChatButton: React.FC<{ userId: string }> = ({ userId }) => {
  const [on, setOn] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOn(true)} className="ml-auto flex items-center gap-1 rounded-full bg-[#EAF1FF] px-3 py-2 text-xs font-bold text-[#0055FF]"><Users className="h-4 w-4" /> Classmates</button>
      {on && <PeerChat userId={userId} onClose={() => setOn(false)} />}
    </>
  );
};

export default PeerChat;
