import React from 'react';
import {
  LayoutDashboard,
  Radio,
  HardDrive,
  Users,
  Share2,
  HelpCircle,
  Bell,
  MessageCircle,
  Sliders,
  ShieldCheck,
  LogOut,
  X,
  ChevronLeft,
  ChevronRight,
  Wifi,
  BookOpen,
} from 'lucide-react';

export type DashboardView =
  | 'overview'
  | 'live_audio'
  | 'vault_materials'
  | 'quizzes'
  | 'announcements'
  | 'chat'
  | 'clients'
  | 'peers'
  | 'settings'
  | 'quran';

interface NavigationDrawerProps {
  currentView: DashboardView;
  onSelectView: (view: DashboardView) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  isCollapsedDesktop: boolean;
  onToggleCollapseDesktop: () => void;
  adminEmail: string;
  onSignOut: () => void;
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  currentView,
  onSelectView,
  isOpenMobile,
  onCloseMobile,
  isCollapsedDesktop,
  onToggleCollapseDesktop,
  adminEmail,
  onSignOut,
}) => {
  const navItems = [
    { id: 'overview' as DashboardView, label: 'Mission Control', icon: LayoutDashboard },
    { id: 'live_audio' as DashboardView, label: 'Live Broadcast', icon: Radio },
    { id: 'chat' as DashboardView, label: 'Live Chat Center', icon: MessageCircle },
    { id: 'quran' as DashboardView, label: 'Quran Hub', icon: BookOpen },
    { id: 'vault_materials' as DashboardView, label: 'Materials Vault', icon: HardDrive },
    { id: 'clients' as DashboardView, label: 'Client Directory', icon: Users },
    { id: 'quizzes' as DashboardView, label: 'Quizzes & Tests', icon: HelpCircle },
    { id: 'announcements' as DashboardView, label: 'Announcements', icon: Bell },
    { id: 'peers' as DashboardView, label: 'Peer Mesh Network', icon: Share2 },
    { id: 'settings' as DashboardView, label: 'Governance & Rules', icon: Sliders },
  ];

  const handleNavClick = (view: DashboardView) => {
    onSelectView(view);
    onCloseMobile();
  };

  return (
    <>
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-40 bg-charcoal-950/40 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen bg-white/95 backdrop-blur-xl border-r border-silver-200 transition-all duration-300 ease-in-out flex flex-col justify-between ${
          isOpenMobile ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${isCollapsedDesktop ? 'lg:w-20' : 'lg:w-64'} w-72`}
      >
        <div>
          <div className="flex items-center justify-between px-4 py-4 border-b border-silver-200">
            <div className="flex items-center gap-3 overflow-hidden">
              <img
                src="/brand/autar-logo.png"
                alt="Authaly"
                className="h-8 w-8 object-contain shrink-0"
              />
              {!isCollapsedDesktop && (
                <div className="truncate">
                  <h2 className="text-sm font-bold tracking-tight text-charcoal-950">AUTHALY</h2>
                  <p className="text-[10px] text-electric-blue font-semibold uppercase tracking-wider">
                    Governance
                  </p>
                </div>
              )}
            </div>

            <button
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg text-charcoal-600 hover:bg-silver-100 transition"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>

            <button
              onClick={onToggleCollapseDesktop}
              className="hidden lg:flex p-1.5 rounded-lg text-charcoal-500 hover:bg-silver-100 hover:text-charcoal-900 transition"
              title={isCollapsedDesktop ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {isCollapsedDesktop ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="p-3 space-y-1.5 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                    isActive
                      ? 'bg-charcoal-950 text-white shadow-sm'
                      : 'text-charcoal-700 hover:bg-silver-100 hover:text-charcoal-950'
                  }`}
                  title={item.label}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-electric-cyan' : 'text-charcoal-500'
                    }`}
                  />
                  {!isCollapsedDesktop && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-silver-200 space-y-2">
          {!isCollapsedDesktop && (
            <div className="px-3 py-2 rounded-xl bg-silver-50 border border-silver-200">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">AAL2 Verified</span>
              </div>
              <p className="mt-1 text-[11px] font-mono text-charcoal-600 truncate">{adminEmail}</p>
            </div>
          )}

          <div className="flex items-center gap-2">
            {!isCollapsedDesktop && (
              <div className="flex items-center gap-1 px-2 text-[10px] font-mono text-charcoal-500">
                <Wifi className="h-3.5 w-3.5 text-electric-blue" />
                <span>16kbps Low-Data</span>
              </div>
            )}
            <button
              onClick={onSignOut}
              className={`flex items-center justify-center gap-2 rounded-xl bg-silver-100 hover:bg-red-50 hover:text-red-700 text-charcoal-800 py-2.5 transition active:scale-[0.98] ${
                isCollapsedDesktop ? 'w-full' : 'flex-1 text-xs font-semibold'
              }`}
              title="Sign Out"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!isCollapsedDesktop && <span>Exit Hub</span>}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
