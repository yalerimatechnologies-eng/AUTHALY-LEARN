import React from 'react';
import { Users, Wifi, ShieldCheck } from 'lucide-react';
import { EmptyState } from './EmptyState';

interface PeerMeshViewProps {
  activePeerCount: number;
  audioBitrateKbps: number;
  roomId: string;
}

export const PeerMeshView: React.FC<PeerMeshViewProps> = ({
  activePeerCount,
  audioBitrateKbps,
  roomId,
}) => {
  return (
    <div className="space-y-6">
      {/* Mesh Status Overview */}
      <div className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal-950">
              Live Mesh Signaling Room
            </h3>
            <p className="text-xs text-charcoal-600 font-mono">Room ID: {roomId}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 border border-emerald-200">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              Signaling Active
            </span>
          </div>
        </div>
      </div>

      {/* Peer Listener Roster */}
      <div className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-silver-200">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-electric-blue" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
              Connected Student Nodes ({activePeerCount})
            </h4>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-charcoal-500 font-mono">
            <Wifi className="h-3 w-3 text-electric-cyan" />
            <span>Target Bitrate: {audioBitrateKbps} kbps</span>
          </div>
        </div>

        {activePeerCount === 0 ? (
          <EmptyState
            icon={Users}
            title="No student peers connected"
            description="When students join the live session, their client nodes will appear here in real time via the P2P signaling mesh."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[...Array(activePeerCount)].map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-3 rounded-2xl bg-silver-50 border border-silver-200"
              >
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-xl bg-white border border-silver-200 flex items-center justify-center font-bold text-xs text-charcoal-900">
                    P{idx + 1}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-charcoal-950">Student Node #{idx + 1}</p>
                    <p className="text-[10px] text-emerald-700 font-medium">Low-Data Saver Mode</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[10px] font-mono text-charcoal-500 bg-white px-2 py-0.5 rounded border border-silver-200">
                  <ShieldCheck className="h-3 w-3 text-electric-blue" />
                  <span>Peer Verified</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
