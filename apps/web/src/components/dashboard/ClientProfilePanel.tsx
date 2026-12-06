import React from 'react';
import { X } from 'lucide-react';
import type { ClientProfile } from '../../services/clientDirectoryService';
import NetworkBadge from './NetworkBadge';

interface ClientProfilePanelProps {
  client: ClientProfile;
  onClose: () => void;
}

export const ClientProfilePanel: React.FC<ClientProfilePanelProps> = ({ client, onClose }) => {
  return (
    <div className="absolute inset-y-0 right-0 z-20 w-full sm:w-80 bg-white border-l border-[#E2E8F0] shadow-xl flex flex-col">
      <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#0A0D14] truncate">Client Profile</h3>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-xl border border-[#E2E8F0] text-[#0A0D14] hover:bg-[#F1F5F9]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 space-y-3 overflow-y-auto text-xs text-[#334155]">
        <div>
          <div className="text-sm font-bold text-[#0A0D14]">{client.fullName}</div>
          <div className="text-[#64748B] break-all">{client.email}</div>
          <div className="mt-1 font-semibold text-[#0055FF]">{client.isOnline ? 'Online now' : `Last seen ${new Date(client.lastSeenAt).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}</div>
        </div>
        <div className="flex items-center justify-between">
          <span>Presence</span>
          <span className="font-semibold">{client.isOnline ? 'Online' : 'Offline'}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Network</span>
          <NetworkBadge quality={client.networkQuality} />
        </div>
        <div className="flex items-center justify-between">
          <span>Speed</span>
          <span className="font-mono">{client.networkSpeedMbps.toFixed(1)} Mbps</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Listening time</span>
          <span>{client.listeningMinutes} mins</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Quizzes completed</span>
          <span>{client.completedQuizzes}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Files downloaded</span>
          <span>{client.downloadedMaterials}</span>
        </div>
      </div>
    </div>
  );
};

export default ClientProfilePanel;
