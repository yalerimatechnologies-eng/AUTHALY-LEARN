import React, { useEffect, useState } from 'react';
import { Gauge, Lock, LockOpen, Mic, MicOff, Radio, Square, UserCheck, Users, Video, VideoOff } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';
import { type P2PAudioBroadcastState, p2pAudio } from '../../services/p2pAudioService';
import { formatDuration } from '../../services/bandwidthMonitor';
import { useNetwork } from '../../services/network';
import type { LiveMode } from '../../services/liveAudio';
import { RaisedHands } from './RaisedHands';
import { VideoRoomView } from '../live/VideoRoomView';
import { confirmDialog } from '../../services/dialog';
import { NoiseToggle } from '../NoiseToggle';
import { LiveSchedulePanel } from './LiveSchedulePanel';
import { audienceText, LiveAudienceCard, loadAudience, type AudienceSummary } from './LiveAudienceCard';

interface LiveBroadcastViewProps {
  audioState: P2PAudioBroadcastState;
  onToggleBroadcast: (mode?: LiveMode) => Promise<void>;
}

export const LiveBroadcastView: React.FC<LiveBroadcastViewProps> = ({ audioState, onToggleBroadcast }) => {
  const [mode, setMode] = useState<LiveMode | null>(null);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [locked, setLocked] = useState(false);
  const [lockProblem, setLockProblem] = useState('');
  const [audience, setAudience] = useState<AudienceSummary | null>(null);
  const [picking, setPicking] = useState(false);
  const network = useNetwork();
  const on = audioState.isBroadcasting;
  const room = on && audioState.mode === 'video' ? p2pAudio.getRoom() : null;

  useEffect(() => {
    if (!on) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [on]);

  useEffect(() => {
    if (!on) setLocked(false);
  }, [on]);

  // Who may join: the class that is on, or the one that will start next.
  useEffect(() => {
    let alive = true;
    loadAudience().then(
      (a) => { if (alive) setAudience({ live: a.live, everyone: a.everyone, count: a.everyone ? null : a.ids.length }); },
      () => { if (alive) setAudience(null); },
    );
    return () => { alive = false; };
  }, [on]);

  const toggleLock = async () => {
    setLockProblem('');
    const result = await getSupabaseClient().client?.rpc('live_lock', { p_on: !locked });
    if (!result || result.error) setLockProblem('Could not change this. Run the newest database file.');
    else setLocked(Boolean(result.data));
  };

  const endClass = () => {
    void confirmDialog({ title: 'End the live class?', message: 'Everyone will be disconnected from the class.', confirmLabel: 'End class', tone: 'danger' }).then((ok) => { if (ok) void onToggleBroadcast(); });
  };

  const audienceButton = (
    <button type="button" onClick={() => setPicking(true)} className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl bg-white/80 px-4 text-left shadow-sm hover:bg-white">
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0055FF]"><UserCheck className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block text-sm font-bold">Who can join</span>
          <span className="block truncate text-xs text-slate-500">{audienceText(audience)}</span>
        </span>
      </span>
      <span className="shrink-0 text-xs font-bold text-[#0055FF]">Choose</span>
    </button>
  );
  const picker = <LiveAudienceCard open={picking} onClose={() => setPicking(false)} onSaved={setAudience} />;

  const start = async () => {
    if (!mode) return;
    setStarting(true);
    try {
      await onToggleBroadcast(mode);
    } finally {
      setStarting(false);
    }
  };

  const choice = (value: LiveMode, label: string, note: string, Icon: typeof Mic) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => setMode(value)}
      className={`flex flex-col items-center gap-2 rounded-3xl border-2 p-6 ${mode === value ? 'border-[#0055FF] bg-blue-50' : 'border-transparent bg-white/70'}`}
    >
      <Icon className="h-10 w-10 text-[#0055FF]" />
      <span className="font-bold">{label}</span>
      <span className="text-xs text-slate-500">{note}</span>
    </button>
  );
  const key = 'flex flex-col items-center gap-1 rounded-2xl p-3 text-xs font-bold';

  if (!on) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
      <div className="authaly-glass space-y-4 p-5">
        <h2 className="text-center text-lg font-bold">Start a live class</h2>
        <div className="grid grid-cols-2 gap-3">
          {choice('audio', 'Audio', 'Uses little data', Mic)}
          {choice('video', 'Video', 'For small classes', Video)}
        </div>
        {audienceButton}
        {network !== 'good' && (
          <p role="status" className="rounded-xl bg-amber-50 p-3 text-center text-sm text-amber-800">
            {network === 'offline' ? 'You are offline.' : 'Your network is weak. Audio is the safer choice.'}
          </p>
        )}
        <button type="button" disabled={!mode || starting || network === 'offline'} onClick={() => void start()} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-red-600 font-bold text-white disabled:opacity-40">
          <Radio className="h-5 w-5" /> {starting ? 'Starting…' : mode ? 'Go live' : 'Choose audio or video'}
        </button>
        {picker}
      </div>
      <LiveSchedulePanel />
    </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="authaly-glass space-y-4 p-4">
        <div className="flex items-center justify-between text-sm font-bold">
          <span className="flex items-center gap-2 rounded-full bg-red-600 px-3 py-1 text-xs text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> LIVE
          </span>
          <span className="font-mono">{formatDuration(Math.max(0, Math.floor((now - (audioState.startedAt ?? now)) / 1000)))}</span>
          <span className="flex items-center gap-1"><Users className="h-4 w-4" /> {audioState.activePeerCount}</span>
        </div>
        {room && <VideoRoomView room={room} leaveLabel="End" onLeave={endClass} />}
        {!room && <div className="h-2.5 overflow-hidden rounded-full bg-slate-200" aria-label="Microphone level">
          <div className="h-full bg-gradient-to-r from-[#0055FF] to-[#00C8FF]" style={{ width: `${audioState.audioLevel}%` }} />
        </div>}
        <button type="button" aria-pressed={locked} onClick={() => void toggleLock()} className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold ${locked ? 'bg-[#06080C] text-white' : 'bg-white'}`}>
          {locked ? <><Lock className="h-5 w-5" /> Students cannot leave until you end the class</> : <><LockOpen className="h-5 w-5" /> Keep students in class</>}
        </button>
        {lockProblem && <p role="alert" className="text-xs text-red-700">{lockProblem}</p>}
        {audienceButton}
        <NoiseToggle className="justify-center text-slate-700" />
        {!room && <div className="grid grid-cols-4 gap-2">
          <button type="button" aria-pressed={audioState.isMuted} onClick={() => p2pAudio.toggleMute()} className={`${key} ${audioState.isMuted ? 'bg-amber-400' : 'bg-white'}`}>
            {audioState.isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}{audioState.isMuted ? 'Muted' : 'Mic on'}
          </button>
          <button type="button" disabled={audioState.mode !== 'video'} aria-pressed={audioState.cameraOff} onClick={() => p2pAudio.toggleCamera()} className={`${key} ${audioState.cameraOff ? 'bg-amber-400' : 'bg-white'} disabled:opacity-40`}>
            {audioState.cameraOff || audioState.mode !== 'video' ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}Camera
          </button>
          <button type="button" aria-pressed={audioState.lowDataMode} onClick={() => p2pAudio.toggleLowDataMode()} className={`${key} ${audioState.lowDataMode ? 'bg-emerald-200' : 'bg-white'}`}>
            <Gauge className="h-6 w-6" />Data saver
          </button>
          <button type="button" onClick={endClass} className={`${key} bg-red-600 text-white`}>
            <Square className="h-6 w-6" />End
          </button>
        </div>}
      </div>
      <RaisedHands />
      {picker}
    </div>
  );
};

export default LiveBroadcastView;
