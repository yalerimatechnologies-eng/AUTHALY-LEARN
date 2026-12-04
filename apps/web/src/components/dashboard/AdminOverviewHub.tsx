import React, { useState, useEffect } from 'react';
import {
  Radio,
  HardDrive,
  Bell,
  HelpCircle,
  Users,
  Hand,
  Check,
  X,
  Volume2,
} from 'lucide-react';
import { type DashboardView } from './NavigationDrawer';
import { type P2PAudioBroadcastState } from '../../services/p2pAudioService';
import { type LearningMaterial, formatBytes } from '../../services/materialService';
import { type Announcement } from '../../services/announcementService';
import { peerModerator, type HandRaiseRequest } from '../../services/peerModeratorService';

interface AdminOverviewHubProps {
  audioState: P2PAudioBroadcastState;
  onToggleBroadcast: () => void;
  onSelectView: (view: DashboardView) => void;
  materials: LearningMaterial[];
  announcements: Announcement[];
  quizzesCount: number;
}

export const AdminOverviewHub: React.FC<AdminOverviewHubProps> = ({
  audioState,
  onToggleBroadcast,
  onSelectView,
  materials,
  announcements,
  quizzesCount,
}) => {
  const [handRaises, setHandRaises] = useState<HandRaiseRequest[]>([]);

  useEffect(() => {
    const unsub = peerModerator.subscribe(setHandRaises);
    return () => unsub();
  }, []);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Live Transmitter Hero Card */}
      <section className="rounded-3xl bg-white p-6 sm:p-8 border border-silver-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                audioState.isBroadcasting
                  ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                  : 'bg-silver-100 text-charcoal-700'
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  audioState.isBroadcasting ? 'text-red-500 animate-pulse' : 'text-charcoal-500'
                }`}
              />
              {audioState.isBroadcasting ? 'LIVE BROADCAST IN PROGRESS' : 'BROADCASTER IN STANDBY'}
            </span>
            <span className="text-xs font-mono text-charcoal-500">
              {audioState.audioBitrateKbps} kbps profile
            </span>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-charcoal-950">
            Authaly Mission Control Hub
          </h2>
          <p className="text-xs sm:text-sm text-charcoal-600">
            Real-time control center for low-data audio lectures, curriculum distribution, and learner assessments.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <button
            onClick={onToggleBroadcast}
            className={`flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-xs font-bold text-white transition active:scale-[0.98] ${
              audioState.isBroadcasting
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-charcoal-950 hover:bg-charcoal-900 shadow-btn-black'
            }`}
          >
            <Radio className="h-4 w-4 text-electric-cyan" />
            <span>{audioState.isBroadcasting ? 'Stop Broadcast' : 'Start Live P2P Broadcast'}</span>
          </button>

          <button
            onClick={() => onSelectView('live_audio')}
            className="flex items-center justify-center gap-2 rounded-2xl bg-silver-100 hover:bg-silver-200 px-4 py-3.5 text-xs font-semibold text-charcoal-900 transition"
          >
            <Volume2 className="h-4 w-4 text-electric-blue" />
            <span>Transmitter Console</span>
          </button>
        </div>
      </section>

      {/* Two Column Grid: Interaction / Hand-Raises & Quick Shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        {/* Left: Real-time Hand-Raise & Moderation Queue (7 cols) */}
        <section className="lg:col-span-7 rounded-3xl bg-white p-6 sm:p-7 border border-silver-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-silver-200">
            <div className="flex items-center gap-2">
              <Hand className="h-4 w-4 text-electric-blue" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal-950">
                Participant Hand-Raise Queue ({handRaises.length})
              </h3>
            </div>
            <span className="text-[11px] font-mono text-emerald-700 font-semibold">Live Signals</span>
          </div>

          {handRaises.length === 0 ? (
            <p className="text-xs text-charcoal-500 text-center py-8">
              No students are currently raising hands.
            </p>
          ) : (
            <div className="space-y-2.5">
              {handRaises.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between p-3.5 rounded-2xl bg-silver-50 border border-silver-200"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-charcoal-950 truncate">
                        {req.studentName}
                      </span>
                      <span
                        className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    {req.topic && (
                      <p className="text-[11px] text-charcoal-600 truncate">{req.topic}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 ml-3">
                    {req.status !== 'approved' && (
                      <button
                        onClick={() => peerModerator.approveRequest(req.id)}
                        className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition"
                        title="Grant speaking privilege"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => peerModerator.dismissRequest(req.id)}
                      className="p-1.5 rounded-lg bg-silver-200 text-charcoal-600 hover:bg-red-50 hover:text-red-600 transition"
                      title="Dismiss request"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: Quick Action Hub & Overview Metrics (5 cols) */}
        <section className="lg:col-span-5 rounded-3xl bg-white p-6 sm:p-7 border border-silver-200 shadow-sm space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal-950 pb-3 border-b border-silver-200">
            Quick Navigation Hub
          </h3>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => onSelectView('vault_materials')}
              className="p-3.5 rounded-2xl bg-silver-50 border border-silver-200 text-left hover:border-electric-blue transition"
            >
              <HardDrive className="h-5 w-5 text-electric-blue mb-2" />
              <p className="text-xs font-bold text-charcoal-950">Vault Materials</p>
              <p className="text-[11px] text-charcoal-500 font-mono">{materials.length} Published</p>
            </button>

            <button
              onClick={() => onSelectView('quizzes')}
              className="p-3.5 rounded-2xl bg-silver-50 border border-silver-200 text-left hover:border-electric-blue transition"
            >
              <HelpCircle className="h-5 w-5 text-electric-cyan mb-2" />
              <p className="text-xs font-bold text-charcoal-950">Quizzes & Tests</p>
              <p className="text-[11px] text-charcoal-500 font-mono">{quizzesCount} Active</p>
            </button>

            <button
              onClick={() => onSelectView('announcements')}
              className="p-3.5 rounded-2xl bg-silver-50 border border-silver-200 text-left hover:border-electric-blue transition"
            >
              <Bell className="h-5 w-5 text-electric-blue mb-2" />
              <p className="text-xs font-bold text-charcoal-950">Announcements</p>
              <p className="text-[11px] text-charcoal-500 font-mono">{announcements.length} Live</p>
            </button>

            <button
              onClick={() => onSelectView('peers')}
              className="p-3.5 rounded-2xl bg-silver-50 border border-silver-200 text-left hover:border-electric-blue transition"
            >
              <Users className="h-5 w-5 text-emerald-600 mb-2" />
              <p className="text-xs font-bold text-charcoal-950">Peer Roster</p>
              <p className="text-[11px] text-charcoal-500 font-mono">
                {audioState.activePeerCount} Connected
              </p>
            </button>
          </div>
        </section>
      </div>

      {/* Recent Materials Strip */}
      <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-silver-200">
          <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
            Recently Distributed Materials
          </h4>
          <button
            onClick={() => onSelectView('vault_materials')}
            className="text-xs text-electric-blue font-semibold hover:underline"
          >
            Open Full Vault
          </button>
        </div>

        {materials.slice(0, 3).map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between p-3 rounded-xl bg-silver-50 text-xs"
          >
            <span className="font-bold text-charcoal-950 truncate max-w-xs">{m.title}</span>
            <span className="font-mono text-[11px] text-charcoal-500">
              {formatBytes(m.sizeBytes)}
            </span>
          </div>
        ))}
      </section>
    </div>
  );
};
