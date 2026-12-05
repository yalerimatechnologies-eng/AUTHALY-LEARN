import React, { useEffect, useRef, useState } from 'react';
import { Hand, LogOut, Radio, Volume2, VolumeX } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';
import { joinLive, type ListenState } from '../../services/liveAudio';
import { recordVisit } from '../../services/securityService';

const LABELS: Record<ListenState, string> = {
  waiting: 'Waiting for your teacher to start…',
  connecting: 'Connecting to the live class…',
  live: 'You are listening live',
  error: 'Connection problem. Trying again…',
};

// Stays mounted while hidden, so audio continues when the learner opens another tab.
export const LiveRoom: React.FC<{ visible: boolean; userId: string }> = ({ visible, userId }) => {
  const [joined, setJoined] = useState(false);
  const [state, setState] = useState<ListenState>('waiting');
  const [detail, setDetail] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const [handUp, setHandUp] = useState(false);
  const [muted, setMuted] = useState(false);

  const hand = async (up: boolean | null) => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.rpc('live_hand', { p_up: up });
    if (error) setDetail('Could not update your hand. Try again.');
    else setHandUp(Boolean(data));
  };

  // The teacher can lower a hand, so keep asking while it is up.
  useEffect(() => {
    if (!handUp) return undefined;
    const timer = window.setInterval(() => void hand(null), 4000);
    return () => window.clearInterval(timer);
  }, [handUp]);

  // Attendance counts only once audio is actually connected.
  useEffect(() => {
    if (state === 'live') recordVisit(true).catch((e) => console.warn('[authaly:attendance]', e));
  }, [state]);

  useEffect(() => {
    if (!joined) return undefined;
    const leave = joinLive(
      userId,
      (next, why) => {
        setState(next);
        setDetail(why ?? '');
      },
      (stream) => {
        if (!audio.current) return;
        audio.current.srcObject = stream;
        void audio.current.play().catch(() => setDetail('Press play to hear the class.'));
      }
    );
    return () => {
      leave();
      void hand(false);
      setMuted(false);
      if (audio.current) audio.current.srcObject = null;
      setState('waiting');
    };
  }, [joined, userId]);

  return (
    <div hidden={!visible} className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto p-4">
      <div className="space-y-4 rounded-3xl bg-white p-6 text-center text-[#0A0D14] shadow-xl">
        <span className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-white ${state === 'live' ? 'animate-pulse bg-red-600' : 'bg-[#0055FF]'}`}>
          <Radio className="h-9 w-9" />
        </span>
        <h2 className="text-lg font-bold">Live class</h2>
        <p role="status" className="text-sm font-semibold">{joined ? LABELS[state] : 'Tap join to listen.'}</p>
        {detail && <p className="text-xs text-red-700">{detail}</p>}
        <audio ref={audio} controls autoPlay muted={muted} className="w-full" hidden={!joined}>
          <track kind="captions" />
        </audio>
        {joined ? (
          <div className="grid grid-cols-3 gap-2 text-xs font-bold">
            <button type="button" aria-pressed={handUp} disabled={state !== 'live'} onClick={() => void hand(!handUp)} className={`flex flex-col items-center gap-1 rounded-2xl p-3 disabled:opacity-40 ${handUp ? 'bg-amber-400' : 'bg-[#F1F5F9]'}`}>
              <Hand className="h-6 w-6" />{handUp ? 'Lower hand' : 'Raise hand'}
            </button>
            <button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)} className="flex flex-col items-center gap-1 rounded-2xl bg-[#F1F5F9] p-3">
              {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}{muted ? 'Sound off' : 'Sound on'}
            </button>
            <button type="button" onClick={() => setJoined(false)} className="flex flex-col items-center gap-1 rounded-2xl bg-red-600 p-3 text-white">
              <LogOut className="h-6 w-6" />Leave
            </button>
          </div>
        ) : (
          <button type="button" className="min-h-[48px] w-full rounded-xl bg-[#0055FF] font-bold text-white" onClick={() => setJoined(true)}>
            Join live class
          </button>
        )}
      </div>
    </div>
  );
};
