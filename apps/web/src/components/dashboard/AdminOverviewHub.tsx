import React, { useEffect, useState } from 'react';
import { Bell, BookOpen, HardDrive, HelpCircle, MessageCircle, Radio, Users } from 'lucide-react';
import { type DashboardView } from './NavigationDrawer';
import { type P2PAudioBroadcastState } from '../../services/p2pAudioService';
import { fetchClientDirectory } from '../../services/clientDirectoryService';

interface AdminOverviewHubProps {
  audioState: P2PAudioBroadcastState;
  onSelectView: (view: DashboardView) => void;
  isLoading: boolean;
  materialsCount: number;
  announcementsCount: number;
  quizzesCount: number;
}

export const AdminOverviewHub: React.FC<AdminOverviewHubProps> = ({
  audioState, onSelectView, isLoading, materialsCount, announcementsCount, quizzesCount,
}) => {
  const [students, setStudents] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    fetchClientDirectory().then((list) => setStudents(list.length), () => setStudents(null));
  }, []);

  const tiles = [
    ['clients', 'Students', students, Users],
    ['vault_materials', 'Materials', isLoading ? undefined : materialsCount, HardDrive],
    ['quizzes', 'Quizzes', isLoading ? undefined : quizzesCount, HelpCircle],
    ['announcements', 'Announcements', isLoading ? undefined : announcementsCount, Bell],
  ] as const;

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => onSelectView('live_audio')} className="authaly-hero flex w-full items-center gap-4 text-left">
        <Radio className={`h-10 w-10 ${audioState.isBroadcasting ? 'animate-pulse' : ''}`} />
        <span>
          <span className="block text-xl font-bold">{audioState.isBroadcasting ? 'You are live' : 'Go live'}</span>
          <span className="block text-sm opacity-80">{audioState.isBroadcasting ? `${audioState.activePeerCount} listening` : 'Audio or video class'}</span>
        </span>
      </button>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([view, label, value, Icon]) => (
          <button key={view} type="button" onClick={() => onSelectView(view)} className="authaly-glass authaly-stat p-4 text-left">
            <Icon className="mb-2 h-6 w-6 text-[#0055FF]" />
            {value === undefined ? <span className="authaly-skeleton block h-8 w-12 rounded" /> : <span className="block text-2xl font-extrabold">{value ?? '–'}</span>}
            <span className="text-xs text-slate-600">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {([['chat', 'Chat', MessageCircle], ['quran', 'Quran Hub', BookOpen]] as const).map(([view, label, Icon]) => (
          <button key={view} type="button" onClick={() => onSelectView(view)} className="authaly-glass authaly-stat flex items-center gap-3 p-4 font-bold">
            <Icon className="h-6 w-6 text-[#0055FF]" /> {label}
          </button>
        ))}
      </div>
    </div>
  );
};
