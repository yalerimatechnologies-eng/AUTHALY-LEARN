import React, { useEffect, useState } from 'react';
import { SuperAdminLogin, type AuthenticatedAdminSession } from './pages/SuperAdminLogin';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { StudentAuth } from './pages/StudentAuth';
import { StudentApp } from './pages/StudentApp';
import { MaintenancePage } from './pages/MaintenancePage';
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

type Boot = 'loading' | 'ready';

function isStudentPath(path: string): boolean {
  return (
    path === ROUTES.studentLogin ||
    path === ROUTES.studentRegister ||
    path === ROUTES.studentHome ||
    path.startsWith(`${ROUTES.studentHome}/`)
  );
}

export const App: React.FC = () => {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  const studentMode = isStudentPath(path);
  const maintenanceMode = path === '/maintenance';

  const [boot, setBoot] = useState<Boot>('loading');
  const [adminSession, setAdminSession] = useState<AuthenticatedAdminSession | null>(null);
  const [studentSession, setStudentSession] = useState<StudentSession | null>(null);
  const [studentNotice, setStudentNotice] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  // Restore the session after a refresh. Admin restore requires a verified role AND aal2.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        if (maintenanceMode) return;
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
  }, [studentMode, maintenanceMode]);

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

  if (maintenanceMode) {
    return <MaintenancePage />;
  }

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
    if (!studentSession) {
      return <StudentAuth initialNotice={studentNotice} onSuccess={setStudentSession} />;
    }
    return <StudentApp session={studentSession} onSignOut={handleStudentSignOut} />;
  }

  if (!adminSession || adminSession.assurance !== 'aal2') {
    return <SuperAdminLogin onSuccess={(session) => setAdminSession(session)} />;
  }

  return <SuperAdminDashboard adminEmail={adminSession.email} onSignOut={handleAdminSignOut} />;
};
