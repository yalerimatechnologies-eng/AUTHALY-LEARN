import { confirmDialog, noticeDialog } from '../services/dialog';
import React, { useState, useEffect } from 'react';
import { BookOpen, LayoutDashboard, LogOut, Menu, MessageCircle, Radio, UserCircle, Users } from 'lucide-react';
import { useNetwork } from '../services/network';
import { RowsSkeleton } from '../components/dashboard/SkeletonLoader';
import type { LiveMode } from '../services/liveAudio';
import { QuranTeacherView } from '../components/dashboard/QuranTeacherView';
import { MaintenanceBanner } from '../components/MaintenanceBanner';
import { GroupsView } from '../components/dashboard/GroupsView';
import { ThemeToggle } from '../components/ThemeToggle';
import { NotificationBell } from '../components/NotificationBell';
import { NavigationDrawer, type DashboardView } from '../components/dashboard/NavigationDrawer';
import { AdminOverviewHub } from '../components/dashboard/AdminOverviewHub';
import { LiveBroadcastView } from '../components/dashboard/LiveBroadcastView';
import { ScheduledStart } from '../components/dashboard/ScheduledStart';
import { useBackGuard } from '../services/backGuard';
import { VaultMaterialsView } from '../components/dashboard/VaultMaterialsView';
import { QuizManagementView } from '../components/dashboard/QuizManagementView';
import { AnnouncementsView } from '../components/dashboard/AnnouncementsView';
import { GovernanceSettingsView } from '../components/dashboard/GovernanceSettingsView';
import { ChatView } from '../components/dashboard/ChatView';
import { ClientDirectoryView } from '../components/dashboard/ClientDirectoryView';
import { p2pAudio, type P2PAudioBroadcastState } from '../services/p2pAudioService';
import {
  fetchPublishedMaterials,
  type LearningMaterial,
} from '../services/materialService';
import {
  fetchPublishedQuizzes,
  type Quiz,
} from '../services/quizService';
import {
  fetchAnnouncements,
  type Announcement,
} from '../services/announcementService';
import {
  fetchGovernanceConfig,
  type PlatformGovernanceConfig,
} from '../services/governanceService';

interface SuperAdminDashboardProps {
  adminEmail: string;
  onSignOut: () => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  adminEmail,
  onSignOut,
}) => {
  const [currentView, setCurrentView] = useState<DashboardView>('overview');
  const [isOpenMobile, setIsOpenMobile] = useState<boolean>(false);
  const [showProfile, setShowProfile] = useState(false);
  const [isCollapsedDesktop, setIsCollapsedDesktop] = useState<boolean>(false);

  const [audioState, setAudioState] = useState<P2PAudioBroadcastState>({
    isBroadcasting: false,
    isMuted: false,
    activePeerCount: 0,
    audioBitrateKbps: 16,
    lowDataMode: true,
    audioLevel: 0,
    roomId: 'authaly-live-hub-main',
  });

  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [governance, setGovernance] = useState<PlatformGovernanceConfig>({
    defaultAudioBitrateKbps: 16,
    enforceLowDataBudget: true,
    maxPeerMeshCapacity: 75,
    allowStudentHandRaise: true,
    allowStudentFileDownload: true,
    sessionEncryptionEnforced: true,
    updatedAt: new Date().toISOString(),
  });
  const [isLoadingMaterials, setIsLoadingMaterials] = useState<boolean>(true);

  const loadAllData = async () => {
    setIsLoadingMaterials(true);
    const [mats, quizData, annData, govData] = await Promise.all([
      fetchPublishedMaterials(),
      fetchPublishedQuizzes(),
      fetchAnnouncements(),
      fetchGovernanceConfig(),
    ]);
    setMaterials(mats);
    setQuizzes(quizData);
    setAnnouncements(annData);
    setGovernance(govData);
    setTimeout(() => setIsLoadingMaterials(false), 200);
  };

  useEffect(() => {
    const unsubAudio = p2pAudio.subscribe(setAudioState);
    loadAllData();

    return () => {
      unsubAudio();
      p2pAudio.stopBroadcast();
    };
  }, []);

  const network = useNetwork();
  const handleToggleBroadcast = async (mode?: LiveMode) => {
    if (audioState.isBroadcasting) {
      p2pAudio.stopBroadcast();
    } else {
      try {
        await p2pAudio.startBroadcast(mode);
      } catch {
        void noticeDialog({ title: 'Microphone needed', message: 'Allow the microphone (and the camera for video), then try again.', tone: 'warning' });
      }
    }
  };

  // The Back button never ends the teacher's class by itself.
  useBackGuard(audioState.isBroadcasting, () => {
    void confirmDialog({ title: 'End the live class?', message: 'Everyone in the class will be disconnected. Choose Stay live to keep teaching.', confirmLabel: 'End class', cancelLabel: 'Stay live', tone: 'danger' }).then((end) => { if (end) void handleToggleBroadcast(); });
  });

  // A planned class starts through here. It reports whether the class really began, so it is never marked started by mistake.
  const startPlanned = async (mode: LiveMode): Promise<boolean> => {
    try {
      await p2pAudio.startBroadcast(mode);
      return true;
    } catch {
      return false;
    }
  };

  return (
    <div className="authaly-admin min-h-screen text-charcoal-950 flex font-sans selection:bg-electric-blue selection:text-white">
      {/* Ambient Visual Glows */}
      <div className="authaly-glow-orb authaly-glow-blue" aria-hidden="true" />
      <div className="authaly-glow-orb authaly-glow-silver" aria-hidden="true" />

      {/* Navigation Drawer */}
      <NavigationDrawer
        currentView={currentView}
        onSelectView={setCurrentView}
        isOpenMobile={isOpenMobile}
        onCloseMobile={() => setIsOpenMobile(false)}
        isCollapsedDesktop={isCollapsedDesktop}
        onToggleCollapseDesktop={() => setIsCollapsedDesktop(!isCollapsedDesktop)}
        adminEmail={adminEmail}
        onSignOut={onSignOut}
      />

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0 z-10">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/80 backdrop-blur-md border-b border-silver-200 px-4 sm:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsOpenMobile(true)}
              className="lg:hidden p-2 rounded-xl text-charcoal-700 hover:bg-silver-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
                {{ overview: 'Home', live_audio: 'Live class', vault_materials: 'Materials', quizzes: 'Quizzes', announcements: 'Announcements', chat: 'Chat', clients: 'Students', peers: 'Home', settings: 'Settings', quran: 'Quran Hub', groups: 'Class groups' }[currentView]}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {network === 'offline' ? 'Offline' : network === 'slow' ? 'Weak network' : 'Online'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle />
            <NotificationBell
              onOpen={(tab) => {
                if (tab === 'chat' || tab === 'clients' || tab === 'quran') setCurrentView(tab);
              }}
            />
            <div className="relative">
              <button type="button" aria-label="My profile" aria-expanded={showProfile} onClick={() => setShowProfile(!showProfile)} className="p-1">
                <UserCircle className="h-7 w-7 text-[#0055FF]" />
              </button>
              {showProfile && (
                <div className="authaly-glass absolute right-0 top-11 z-40 w-64 space-y-3 bg-white p-4 text-sm">
                  <p className="break-all font-bold">{adminEmail}</p>
                  <p className="text-xs text-emerald-700">Super Administrator, two-factor verified</p>
                  <button type="button" onClick={onSignOut} className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-2 font-bold text-red-700">
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <MaintenanceBanner />

        <ScheduledStart isBroadcasting={audioState.isBroadcasting} onStart={startPlanned} />

        {/* Dashboard Viewport */}
        <main className="flex-1 p-4 pb-24 sm:p-8 sm:pb-24 lg:pb-8 max-w-7xl w-full mx-auto space-y-6 sm:space-y-8">
          {currentView === 'overview' && (
            <AdminOverviewHub
              audioState={audioState}
              onSelectView={setCurrentView}
              isLoading={isLoadingMaterials}
              materialsCount={materials.length}
              announcementsCount={announcements.length}
              quizzesCount={quizzes.length}
            />
          )}

          {currentView === 'live_audio' && (
            <LiveBroadcastView
              audioState={audioState}
              onToggleBroadcast={handleToggleBroadcast}
            />
          )}

          {currentView === 'chat' && <ChatView />}

          {currentView === 'quran' && <QuranTeacherView onOpenChat={() => setCurrentView('chat')} />}

          {currentView === 'clients' && <ClientDirectoryView />}

          {currentView === 'groups' && <GroupsView />}

          {currentView === 'vault_materials' && (
            <VaultMaterialsView
              materials={materials}
              isLoading={isLoadingMaterials}
              onRefresh={loadAllData}
              onMaterialsUpdated={setMaterials}
            />
          )}

          {isLoadingMaterials && (currentView === 'quizzes' || currentView === 'announcements') && <RowsSkeleton />}

          {!isLoadingMaterials && currentView === 'quizzes' && (
            <QuizManagementView quizzes={quizzes} onQuizzesUpdated={setQuizzes} />
          )}

          {!isLoadingMaterials && currentView === 'announcements' && (
            <AnnouncementsView
              announcements={announcements}
              onAnnouncementsUpdated={setAnnouncements}
            />
          )}

          {currentView === 'settings' && (
            <GovernanceSettingsView config={governance} onConfigUpdated={setGovernance} />
          )}
        </main>

        <nav className="authaly-glass-bar fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 pb-1 lg:hidden">
          {([
            ['overview', 'Home', LayoutDashboard],
            ['live_audio', 'Live', Radio],
            ['chat', 'Chat', MessageCircle],
            ['clients', 'Students', Users],
            ['quran', 'Quran', BookOpen],
          ] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-current={currentView === id ? 'page' : undefined} onClick={() => setCurrentView(id)} className={`flex min-h-[58px] flex-col items-center justify-center gap-1 text-[10px] ${currentView === id ? 'font-bold text-[#0055FF]' : 'text-slate-500'}`}>
              <span className={`rounded-2xl px-3 py-1 ${currentView === id ? 'authaly-nav-active' : ''}`}><Icon className="h-5 w-5" /></span>
              {label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
};
