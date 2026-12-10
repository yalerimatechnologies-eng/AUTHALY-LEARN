import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Hand, Lock, LogOut, Mic, MicOff, Phone, PhoneOff, Radio, Video, Volume2, VolumeX } from 'lucide-react';
import { startRing, stopRing } from '../../services/ringtone';
import { listenHands, signalHand } from '../../services/handSignal';
import { joinLive, liveStatus, type ListenState, type Listener, type LiveInfo } from '../../services/liveAudio';
import { getSupabaseClient } from '../../services/authService';
import { recordVisit } from '../../services/securityService';
import { useNetwork } from '../../services/network';
import { currentPerson, VideoRoom } from '../../services/videoRoom';
import { getLocalMedia } from '../../services/liveMedia';
import { NoiseToggle } from '../NoiseToggle';
import { cleanTrack, levelOf, micConstraints } from '../../services/voiceClean';
import { VideoRoomView } from '../live/VideoRoomView';
import { LiveSchedule } from './LiveSchedule';
import { useBackGuard } from '../../services/backGuard';
import { confirmDialog } from '../../services/dialog';
import { BrandLogo } from '../Brand';

const LABELS: Record<ListenState, string> = {
  waiting: 'Waiting for the class…',
  connecting: 'Connecting…',
  live: 'You are live',
  error: 'Connection problem. Trying again…',
};

// Stays mounted while hidden, so audio continues when the learner opens another tab.
export const LiveRoom: React.FC<{ visible: boolean; userId: string; onLive: (live: boolean) => void; onOpen?: () => void }> = ({ visible, userId, onLive, onOpen }) => {
  const [declined, setDeclined] = useState('');
  const [info, setInfo] = useState<LiveInfo | null>(null);
  const [join, setJoin] = useState<'audio' | 'video' | null>(null);
  const [state, setState] = useState<ListenState>('waiting');
  const [detail, setDetail] = useState('');
  const [handUp, setHandUp] = useState(false);
  const [muted, setMuted] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const player = useRef<HTMLVideoElement | null>(null);
  const listener = useRef<Listener | null>(null);
  const micTrack = useRef<MediaStreamTrack | null>(null);
  const micClean = useRef<(() => void) | null>(null);
  const network = useNetwork();
  const [room, setRoom] = useState<VideoRoom | null>(null);
  const visited = useRef(false);
  // The class this student actually joined. A poll that briefly reports no class must not tear the room down.
  const [joinedSession, setJoinedSession] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const notLiveSince = useRef(0);
  const modeSeen = useRef<'audio' | 'video' | null>(null);
  if (info?.mode) modeSeen.current = info.mode as 'audio' | 'video';
  if (!join) modeSeen.current = info?.mode ? (info.mode as 'audio' | 'video') : null;
  const classMode = info?.mode ?? (join ? modeSeen.current : null);
  const videoClass = classMode === 'video';
  const live = Boolean(info?.live);
  const locked = Boolean(info?.live && info.locked);
  // The Back button never ends a class by itself: it brings the class to the front and asks.
  useBackGuard(join !== null, () => {
    onOpen?.();
    if (locked) { setDetail('Your teacher is keeping everyone in class until it ends.'); return; }
    void confirmDialog({ title: 'Leave the class?', message: 'You can stay in the class and use the other tabs. Leave only if you are done.', confirmLabel: 'Leave class', cancelLabel: 'Stay in class', tone: 'danger' }).then((leave) => { if (leave) setJoin(null); });
  });
  const mayTalk = Boolean(info?.speak);

  useEffect(() => onLive(live), [live, onLive]);

  // A class that starts rings this phone until the student answers or declines.
  const ringing = Boolean(info?.live && !join && info.sessionId && declined !== info.sessionId);
  useEffect(() => {
    if (!ringing) return undefined;
    startRing();
    return () => stopRing();
  }, [ringing]);
  const answer = (mode: 'audio' | 'video') => {
    setJoin(mode);
    onOpen?.();
  };

  // Remember a joined class, so a locked class takes the student straight back in after leaving the app.
  useEffect(() => {
    if (join && info?.sessionId) {
      try { localStorage.setItem('authaly.live.joined', JSON.stringify({ session: info.sessionId, mode: join })); } catch { /* optional */ }
    }
    if (info && !info.live) {
      try { localStorage.removeItem('authaly.live.joined'); } catch { /* optional */ }
    }
  }, [join, info]);

  useEffect(() => {
    if (join || !locked || !info?.sessionId) return;
    try {
      const saved = JSON.parse(localStorage.getItem('authaly.live.joined') ?? 'null') as { session: string; mode: 'audio' | 'video' } | null;
      if (saved?.session === info.sessionId) setJoin(saved.mode);
    } catch { /* optional */ }
  }, [join, locked, info]);

  // The browser can only warn: no web page can truly stop a person closing it.
  useEffect(() => {
    if (!join || !locked) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [join, locked]);

  // Learn whether a class is on, before anyone joins.
  useEffect(() => {
    if (join) return undefined;
    const check = () => void liveStatus().then(setInfo, (e) => console.warn('[authaly:live_status]', e));
    check();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, 3000);
    // Tapping a 'class started' notification opens this tab and wakes the app: look again at once, not at the next tick.
    const wake = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', check);
    };
  }, [join, visible]);

  // A video class is a room where everyone sees everyone. This replaces the one-way picture.
  useEffect(() => {
    if (!join || !videoClass) return undefined;
    const check = () => void liveStatus().then(setInfo, () => undefined);
    const timer = window.setInterval(check, 2500);
    // When the teacher answers a raised hand, look straight away.
    const unhand = listenHands({ speak: (id) => { if (id === userId) check(); } });
    const wake = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      unhand();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', check);
    };
  }, [join, videoClass, userId]);

  // Remember which class was joined; follow the teacher only if a different class really starts.
  useEffect(() => {
    if (!join) { setJoinedSession(null); return; }
    if (info?.live && info.sessionId && info.sessionId !== joinedSession) setJoinedSession(info.sessionId);
  }, [join, info, joinedSession]);

  useEffect(() => {
    if (!join || !videoClass || !joinedSession) return undefined;
    let r: VideoRoom | null = null;
    let off = false;
    visited.current = false;
    setState('connecting');
    let stopAudio: (() => void) | undefined;
    void (async () => {
      try {
        const [who, media] = await Promise.all([currentPerson(), getLocalMedia(join === 'video')]);
        stopAudio = media.stopAudio;
        if (off) { stopAudio?.(); return; }
        if (media.audio) media.audio.enabled = false; // students join muted, and tap to speak
        r = new VideoRoom({
          sessionId: joinedSession,
          self: { id: who.id, name: who.name, role: 'student', camera: Boolean(media.video), mic: false, soundOnly: join === 'audio' },
          audio: media.audio, video: media.video,
        });
        r.onChange(() => {
          if (r && !visited.current && r.connectedCount() > 0) {
            visited.current = true;
            setState('live');
            recordVisit(true).catch((e) => console.warn('[authaly:attendance]', e));
          }
        });
        await r.start();
        if (off) { r.leave(); return; }
        setRoom(r);
        setDetail(media.problem);
      } catch (e) {
        setState('error');
        setDetail(e instanceof Error ? e.message : 'Could not join the class.');
      }
    })();
    return () => {
      off = true;
      r?.leave();
      stopAudio?.();
      setHandUp(false);
      void getSupabaseClient().client?.rpc('live_hand', { p_up: false });
      setRoom(null);
      setState('waiting');
    };
  }, [join, videoClass, joinedSession]);

  const stopMic = () => {
    listener.current?.setMic(null);
    micTrack.current?.stop();
    micTrack.current = null;
    micClean.current?.();
    micClean.current = null;
    setMicOn(false);
  };

  const hand = async (up: boolean | null) => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.rpc('live_hand', { p_up: up });
    if (error) setDetail('Could not update your hand. Try again.');
    else { setHandUp(Boolean(data)); if (up !== null) signalHand(); }
  };

  // The teacher can lower a hand, so keep asking while it is up.
  useEffect(() => {
    if (!handUp) return undefined;
    const timer = window.setInterval(() => void hand(null), 4000);
    return () => window.clearInterval(timer);
  }, [handUp]);

  // Permission withdrawn: the microphone goes off at once.
  useEffect(() => {
    if (!mayTalk) stopMic();
  }, [mayTalk]);

  // When the teacher accepts a raised hand the microphone opens by itself, so the student never has to find the button.
  // When the permission is withdrawn it closes again.
  const wasAllowed = useRef(false);
  useEffect(() => {
    if (!room || !videoClass) { wasAllowed.current = false; return; }
    if (mayTalk && !wasAllowed.current) { room.setMic(true); setHandUp(false); setDetail(''); }
    if (!mayTalk && wasAllowed.current) { room.setMic(false); }
    wasAllowed.current = mayTalk;
  }, [mayTalk, room, videoClass]);

  // Attendance counts only once the class is actually connected.
  useEffect(() => {
    if (state === 'live') recordVisit(true).catch((e) => console.warn('[authaly:attendance]', e));
  }, [state]);

  // Leaving because the class ended is immediate. A class that merely stopped answering (teacher's phone locked,
  // network blip) is waited for: the student stays in and the room recovers by itself.
  useEffect(() => {
    if (!join || !info) { notLiveSince.current = 0; setHolding(false); return undefined; }
    if (info.live) { notLiveSince.current = 0; setHolding(false); return undefined; }
    if (!info.stale && info.stale !== undefined) { setHolding(false); setJoin(null); return undefined; }
    if (!notLiveSince.current) notLiveSince.current = Date.now();
    const waited = Date.now() - notLiveSince.current;
    const limit = info.stale ? 15 * 60000 : 120000;
    if (waited >= limit) { setHolding(false); setJoin(null); } else setHolding(true);
    return undefined;
  }, [info, join]);

  useEffect(() => {
    if (!join || videoClass) return undefined;
    const el = player.current;
    const current = joinLive(
      userId,
      join === 'audio',
      (next, why) => {
        setState(next);
        setDetail(why ?? '');
      },
      (stream) => {
        if (!el) return;
        el.srcObject = stream;
        void el.play().then(() => setBlocked(false), () => setBlocked(true));
      },
      setInfo
    );
    listener.current = current;
    return () => {
      stopMic();
      current.leave();
      listener.current = null;
      if (el) el.srcObject = null;
      void hand(false);
      setState('waiting');
      setMuted(false);
      setBlocked(false);
    };
  }, [join, userId, videoClass]);

  const toggleMic = async () => {
    if (micOn) return stopMic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
      // While this phone plays the teacher, the microphone needs a louder voice to open, so the speaker cannot talk back into the class.
      const heard = levelOf(player.current?.srcObject as MediaStream | null);
      const cleaned = cleanTrack(stream.getAudioTracks()[0], heard.read);
      micClean.current = () => { cleaned.stop(); heard.stop(); };
      micTrack.current = cleaned.track;
      listener.current?.setMic(micTrack.current);
      setMicOn(true);
    } catch {
      setDetail('Allow the microphone in your browser, then try again.');
    }
  };

  const showVideo = join === 'video' && classMode === 'video';
  const key = 'flex flex-col items-center gap-1 rounded-2xl p-3 disabled:opacity-40';
  const primary = 'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl font-bold text-white bg-[#0055FF]';

  const incoming = ringing && info && createPortal(
    <div role="alertdialog" aria-label="Class is calling" className="authaly-chat-bg fixed inset-0 z-[70] flex flex-col items-center justify-between px-6 py-12 text-center text-white">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-white/70">Authaly class</p>
        <h2 className="text-2xl font-extrabold">{info.mode === 'video' ? 'Live video class is calling' : 'Live audio class is calling'}</h2>
        <p className="text-sm text-white/80">Your teacher has started the class.</p>
      </div>
      <div className="relative flex h-40 w-40 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-white/20" />
        <span className="absolute inset-4 animate-pulse rounded-full bg-white/20" />
        <BrandLogo alt="" width={112} height={112} className="relative h-28 w-28" />
      </div>
      <div className="grid w-full max-w-xs gap-3">
        {info.mode === 'video' && (
          <button type="button" onClick={() => answer('video')} className="flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-emerald-500 text-base font-bold text-white"><Video className="h-5 w-5" /> Answer with video</button>
        )}
        <button type="button" onClick={() => answer('audio')} className="flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-emerald-500 text-base font-bold text-white"><Phone className="h-5 w-5" /> {info.mode === 'video' ? 'Answer with sound only' : 'Answer'}</button>
        <button type="button" onClick={() => setDeclined(info.sessionId ?? '')} className="flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-red-600 text-base font-bold text-white"><PhoneOff className="h-5 w-5" /> Not now</button>
      </div>
    </div>,
    document.body,
  );

  return (
    <>
    {incoming}
    <div hidden={!visible} className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto p-4">
      <div className="space-y-4 rounded-3xl bg-white p-5 text-center text-[#0A0D14] shadow-xl">
        {!info ? (
          <div role="status" aria-label="Checking for a live class" className="space-y-3">
            <div className="authaly-skeleton mx-auto h-20 w-20 rounded-full" />
            <div className="authaly-skeleton mx-auto h-4 w-40 rounded" />
          </div>
        ) : !live && !(join && holding) ? (
          <div className="py-10 text-slate-500">
            <Radio className="mx-auto mb-3 h-12 w-12 opacity-40" />
            <p className="font-bold">No live class right now</p>
          </div>
        ) : (
          <>
            <span className="mx-auto flex w-fit items-center gap-2 rounded-full bg-red-600 px-4 py-1 text-xs font-bold text-white">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> LIVE {classMode === 'video' ? 'VIDEO' : 'AUDIO'}
            </span>
            {join && !holding && <p role="status" className="text-sm font-semibold">{LABELS[state]}</p>}
            {join && videoClass && mayTalk && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Your teacher accepted your hand. Your microphone is on. Speak now.</p>}
            {join && holding && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-800">The class connection was interrupted. You are still in class. Reconnecting…</p>}
            {!showVideo && (
              <span className={`mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#0055FF] text-white ${state === 'live' ? 'animate-pulse' : ''}`}>
                {info.mode === 'video' && !join ? <Video className="h-10 w-10" /> : <Radio className="h-10 w-10" />}
              </span>
            )}
          </>
        )}
        {join && videoClass && room && (live || holding) && (
          <>
            <VideoRoomView room={room} leaveLabel={locked ? 'In class' : 'Leave'} onLeave={() => { if (locked) setDetail('Your teacher is keeping everyone in class until it ends.'); else setJoin(null); }}
              cameraSource={async () => (await getLocalMedia(true)).video} />
            {/* Raising a hand never depends on the microphone: a student can ask while already talking. */}
            <button type="button" aria-pressed={handUp} onClick={() => void hand(!handUp)} className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold ${handUp ? 'bg-amber-400' : 'bg-[#F1F5F9]'}`}>
              <Hand className="h-5 w-5" />{handUp ? 'Lower hand' : 'Raise hand'}
            </button>
          </>
        )}
        <video ref={player} autoPlay playsInline muted={muted} hidden={!showVideo || !live || videoClass} className="aspect-[4/3] w-full rounded-2xl bg-black object-cover">
          <track kind="captions" />
        </video>
        {detail && <p role="alert" className="text-xs text-red-700">{detail}</p>}

        {live && !join && (
          <div className="space-y-2">
            {info?.mode === 'video' ? (
              <>
                <button type="button" className={primary} onClick={() => setJoin('video')}><Video className="h-5 w-5" /> Join with video</button>
                <button type="button" className="min-h-[48px] w-full rounded-2xl bg-[#F1F5F9] text-sm font-bold" onClick={() => setJoin('audio')}>
                  Sound only (saves data){network === 'slow' ? ' - best for your network' : ''}
                </button>
              </>
            ) : (
              <button type="button" className={primary} onClick={() => setJoin('audio')}><Radio className="h-5 w-5" /> Join class</button>
            )}
          </div>
        )}

        {join && mayTalk && <NoiseToggle className="justify-center text-slate-700" />}
        {join && !videoClass && (
          <>
            {blocked && <button type="button" className={primary} onClick={() => void player.current?.play().then(() => setBlocked(false))}>Tap to hear the class</button>}
            {mayTalk && (
              <button type="button" aria-pressed={micOn} disabled={state !== 'live'} onClick={() => void toggleMic()} className={`${primary} ${micOn ? '!bg-emerald-600' : ''} disabled:opacity-40`}>
                {micOn ? <><Mic className="h-5 w-5" /> You are speaking. Tap to mute</> : <><MicOff className="h-5 w-5" /> Teacher allows you. Tap to speak</>}
              </button>
            )}
            {locked && <p role="status" className="rounded-xl bg-slate-100 p-3 text-xs font-semibold">Your teacher is keeping everyone in class until it ends.</p>}
            <div className="grid grid-cols-3 gap-2 text-xs font-bold">
              <button type="button" aria-pressed={handUp} disabled={state !== 'live'} onClick={() => void hand(!handUp)} className={`${key} ${handUp ? 'bg-amber-400' : 'bg-[#F1F5F9]'}`}>
                <Hand className="h-6 w-6" />{handUp ? 'Lower hand' : 'Raise hand'}
              </button>
              <button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)} className={`${key} bg-[#F1F5F9]`}>
                {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}{muted ? 'Sound off' : 'Sound on'}
              </button>
              {locked ? (
                <div className={`${key} bg-slate-100 text-slate-600`}><Lock className="h-6 w-6" />In class</div>
              ) : (
                <button type="button" onClick={() => setJoin(null)} className={`${key} bg-red-600 text-white`}>
                  <LogOut className="h-6 w-6" />Leave
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {!join && <LiveSchedule visible={visible} />}
    </div>
    </>
  );
};
