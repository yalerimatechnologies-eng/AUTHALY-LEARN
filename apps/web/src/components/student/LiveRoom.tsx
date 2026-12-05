import React, { useEffect, useRef, useState } from 'react';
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
      if (audio.current) audio.current.srcObject = null;
      setState('waiting');
    };
  }, [joined, userId]);

  return (
    <div hidden={!visible} className="authaly-chat-bg min-h-0 flex-1 overflow-y-auto p-4">
      <div className="space-y-4 rounded-3xl bg-white p-6 text-center text-[#0A0D14] shadow-xl">
        <h2 className="text-lg font-bold">Live class</h2>
        <p role="status" className="text-sm font-semibold">{joined ? LABELS[state] : 'Tap join to listen to your teacher.'}</p>
        <p className="text-xs text-slate-500">Listen only: your microphone is never used here. To ask a question, use Chat.</p>
        {detail && <p className="text-xs text-red-700">{detail}</p>}
        <audio ref={audio} controls autoPlay className="w-full" hidden={!joined}>
          <track kind="captions" />
        </audio>
        <button type="button" className={`min-h-[48px] w-full rounded-xl font-bold text-white ${joined ? 'bg-red-600' : 'bg-[#0055FF]'}`} onClick={() => setJoined(!joined)}>
          {joined ? 'Leave live class' : 'Join live class'}
        </button>
      </div>
    </div>
  );
};
