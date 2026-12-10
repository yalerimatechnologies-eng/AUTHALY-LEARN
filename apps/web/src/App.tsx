import React, { Suspense, useEffect, useState } from 'react';
import type { AuthenticatedAdminSession } from './pages/SuperAdminLogin';
import { StudentAuth } from './pages/StudentAuth';
import { StudentApp } from './pages/StudentApp';
import {
  onSignedOut,
  restoreAdminSession,
  restoreStudentSession,
  signOutCurrentUser,
  signOutSuperAdmin,
  type StudentSession,
} from './services/authService';
import { chatEngine } from './services/chatService';
import { ROUTES } from '@authaly/shared';
import { OWNER_PATH } from './services/ownerService';
import { LogoLoader } from './components/LogoLoader';
import { MaintenanceGate } from './components/MaintenanceScreen';

// Students never download the administrator screens, which keeps their first load small.
const SuperAdminLogin = React.lazy(() => import('./pages/SuperAdminLogin').then((m) => ({ default: m.SuperAdminLogin })));
const SuperAdminDashboard = React.lazy(() => import('./pages/SuperAdminDashboard').then((m) => ({ default: m.SuperAdminDashboard })));
const waiting = (
  <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
    <LogoLoader label="Loading Authaly…" />
  </div>
);

type Boot = 'loading' | 'ready';

// Administrator surfaces live only under their dedicated secure paths.
// Every other path (including "/") is the public client entry.
function isAdminPath(path: string): boolean {
  return (
    path === ROUTES.superAdminLogin ||
    path.startsWith(`${ROUTES.superAdminLogin}/`) ||
    path === ROUTES.superAdminDashboard ||
    path.startsWith(`${ROUTES.superAdminDashboard}/`)
  );
}

const TeacherPortal = React.lazy(() => import('./pages/TeacherPortal').then((m) => ({ default: m.TeacherPortal })));
const ReleaseNotesPage = React.lazy(() => import('./pages/ReleaseNotesPage').then((m) => ({ default: m.ReleaseNotesPage })));
const DownloadPage = React.lazy(() => import('./pages/DownloadPage').then((m) => ({ default: m.DownloadPage })));
const OwnerPortal = React.lazy(() => import('./pages/OwnerPortal').then((m) => ({ default: m.OwnerPortal })));

const MainApp: React.FC = () => {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  const studentMode = !isAdminPath(path);

  const [boot, setBoot] = useState<Boot>('loading');
  const [adminSession, setAdminSession] = useState<AuthenticatedAdminSession | null>(null);
  const [studentSession, setStudentSession] = useState<StudentSession | null>(null);
  const [studentNotice, setStudentNotice] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [recovering] = useState(
    () => studentMode && new URLSearchParams(window.location.search).has('reset')
  );

  // Restore the session after a refresh. Admin restore requires a verified role AND aal2.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        if (studentMode) {
          const result = await restoreStudentSession();
          if (cancelled) return;
          if (result.kind === 'ok') setStudentSession(result.session);
          else if (result.kind === 'suspended') {
            await signOutCurrentUser();
            setStudentNotice('This account is suspended. Contact the administrator.');
          } else if (result.kind === 'pending') {
            await signOutCurrentUser();
            setStudentNotice('This account is awaiting activation.');
          }
        } else {
          const restored = await restoreAdminSession();
          if (!cancelled && restored) setAdminSession(restored);
        }
      } catch (e) {
        if (!cancelled) {
          console.warn('[authaly:session_restore]', e);
          setBootError('Could not restore your session. Check your connection and reload.');
        }
      } finally {
        if (!cancelled) setBoot('ready');
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [studentMode]);

  // Session ended elsewhere / expired: drop all local state and cached conversations.
  useEffect(() => {
    return onSignedOut(() => {
      chatEngine.reset();
      setAdminSession(null);
      setStudentSession(null);
    });
  }, []);

  const handleAdminSignOut = async () => {
    await signOutSuperAdmin();
    chatEngine.reset();
    setAdminSession(null);
  };

  const handleStudentSignOut = async () => {
    await signOutCurrentUser();
    chatEngine.reset();
    setStudentSession(null);
  };

  if (boot === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-sm text-[#64748B]" role="status">
        Loading Authaly…
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] p-6 text-center">
        <p className="text-sm text-[#0A0D14]" role="alert">{bootError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[44px] px-5 rounded-xl bg-[#0055FF] text-white text-sm font-semibold"
        >
          Reload
        </button>
      </div>
    );
  }

  if (studentMode) {
    // Opened from a password-reset email: choose the new password before anything else.
    if (recovering) {
      return <StudentAuth initialMode="newPassword" onSuccess={setStudentSession} />;
    }
    if (!studentSession) {
      return <StudentAuth initialNotice={studentNotice} onSuccess={setStudentSession} />;
    }
    return <StudentApp session={studentSession} onSignOut={handleStudentSignOut} />;
  }

  return (
    <Suspense fallback={waiting}>
      {!adminSession || adminSession.assurance !== 'aal2' ? (
        <SuperAdminLogin onSuccess={(session) => setAdminSession(session)} />
      ) : (
        <SuperAdminDashboard adminEmail={adminSession.email} onSignOut={handleAdminSignOut} />
      )}
    </Suspense>
  );
};

// The owner entrance is completely separate from the student and teacher apps.
const Routes: React.FC = () => {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  if (path === '/teacher' || path.startsWith('/teacher/')) {
    return (
      <Suspense fallback={waiting}>
        <TeacherPortal />
      </Suspense>
    );
  }
  if (path === '/release-notes' || path === '/release-notes/') {
    return (
      <Suspense fallback={waiting}>
        <ReleaseNotesPage />
      </Suspense>
    );
  }
  if (path === '/download' || path === '/download/') {
    return (
      <Suspense fallback={waiting}>
        <DownloadPage />
      </Suspense>
    );
  }
  if (path === OWNER_PATH || path.startsWith(`${OWNER_PATH}/`)) {
    return (
      <Suspense fallback={waiting}>
        <OwnerPortal />
      </Suspense>
    );
  }
  return <MainApp />;
};

export const App: React.FC = () => (
  <MaintenanceGate>
    <Routes />
  </MaintenanceGate>
);
