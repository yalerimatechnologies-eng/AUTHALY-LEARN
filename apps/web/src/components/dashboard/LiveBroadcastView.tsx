import React, { useEffect, useState } from 'react';
import {
  Radio,
  Mic,
  MicOff,
  Users,
  ShieldCheck,
  Gauge,
  Signal,
  Sliders,
} from 'lucide-react';
import { RaisedHands } from './RaisedHands';
import { type P2PAudioBroadcastState, p2pAudio } from '../../services/p2pAudioService';
import { calculateAudioBudget, formatDuration } from '../../services/bandwidthMonitor';

interface LiveBroadcastViewProps {
  audioState: P2PAudioBroadcastState;
  onToggleBroadcast: () => Promise<void>;
}

export const LiveBroadcastView: React.FC<LiveBroadcastViewProps> = ({
  audioState,
  onToggleBroadcast,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!audioState.isBroadcasting) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [audioState.isBroadcasting]);

  // 180 minutes = 3 full hours under 50 MB budget
  const budget3Hours = calculateAudioBudget(audioState.audioBitrateKbps, 180, 50);

  return (
    <div className="space-y-6">
      {audioState.isBroadcasting && <RaisedHands />}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] text-[#0A0D14]">
              <span
                className={`w-2 h-2 rounded-full ${
                  audioState.isBroadcasting ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {audioState.isBroadcasting
                ? 'LIVE CRYSTAL-VOICE STREAM ACTIVE'
                : 'TRANSMITTER STANDBY'}
            </div>
            <h2 className="text-xl font-bold text-[#0A0D14]">
              P2P Low-Data Crystal Voice Transmitter
            </h2>
            <p className="text-sm text-[#64748B] max-w-2xl">
              Engineered with a 5-stage WebAudio vocal clarity DSP chain (85 Hz rumble filter, 250 Hz de-mud, 3.2 kHz presence boost, 6.5 kHz air shelf, and broadcast compressor) delivering studio-clear speech at{' '}
              <span className="font-semibold text-[#0A0D14]">
                {budget3Hours.estimatedMegabytes} MB for 3 full hours
              </span>{' '}
              (up to {budget3Hours.maxSupportedHoursForBudget} hours on a single 50 MB data pack).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {audioState.isBroadcasting && (
              <button
                type="button"
                onClick={() => p2pAudio.toggleMute()}
                className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold border transition ${
                  audioState.isMuted
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#0A0D14] hover:bg-[#F1F5F9]'
                }`}
              >
                {audioState.isMuted ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    Unmute Mic
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-emerald-600" />
                    Mute Mic
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => p2pAudio.toggleLowDataMode()}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold border border-[#E2E8F0] bg-[#F8FAFC] text-[#0A0D14] hover:bg-[#F1F5F9] transition"
            >
              <Gauge className="w-4 h-4 text-[#0055FF]" />
              {audioState.lowDataMode
                ? '16 kbps Ultra-Saver (20.6 MB / 3h)'
                : '24 kbps HD Voice (30.9 MB / 3h)'}
            </button>

            <button
              type="button"
              onClick={() => void onToggleBroadcast()}
              className={`inline-flex items-center gap-2 px-6 py-3 rounded-xl text-xs font-semibold text-white shadow-sm transition ${
                audioState.isBroadcasting
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#06080C] hover:bg-[#1E293B]'
              }`}
            >
              <Radio className="w-4 h-4" />
              {audioState.isBroadcasting ? 'Stop Live Broadcast' : 'Start Live Broadcast'}
            </button>
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <div className="text-xs text-[#64748B] flex items-center justify-between">
              <span>Live Session Clock</span>
              <Signal className="w-4 h-4 text-[#0055FF]" />
            </div>
            <div className="text-xl font-bold font-mono text-[#0A0D14] mt-1">
              {formatDuration(elapsedSeconds)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">Room: {audioState.roomId}</div>
          </div>

          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <div className="text-xs text-[#64748B] flex items-center justify-between">
              <span>Connected Listeners</span>
              <Users className="w-4 h-4 text-[#0055FF]" />
            </div>
            <div className="text-xl font-bold text-[#0A0D14] mt-1">
              {audioState.activePeerCount}
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">Students connected now</div>
          </div>

          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <div className="text-xs text-[#64748B] flex items-center justify-between">
              <span>3-Hour Data Consumption</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-bold text-[#0A0D14] mt-1">
              {budget3Hours.estimatedMegabytes} MB / 50 MB
            </div>
            <div className="text-[11px] text-emerald-700 mt-1">
              {budget3Hours.remainingMegabytes} MB spared after 3 hours
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <div className="text-xs text-[#64748B] flex items-center justify-between">
              <span>Crystal Voice DSP Level</span>
              <Sliders className="w-4 h-4 text-[#0055FF]" />
            </div>
            <div className="mt-2 h-2.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#0055FF] to-[#00C8FF] transition-all duration-100"
                style={{ width: `${audioState.audioLevel}%` }}
              />
            </div>
            <div className="text-[11px] text-[#64748B] mt-1.5">
              Noise reduction and voice clarity on
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveBroadcastView;
