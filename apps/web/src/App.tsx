import React, { useCallback, useEffect, useState } from 'react';
import { SuperAdminLogin, type AuthenticatedAdminSession } from './pages/SuperAdminLogin';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { getSupabaseClient, restoreSuperAdmin, signOutSuperAdmin } from './services/authService';
import { StudentApp } from './pages/StudentApp';

// Loaded only on /owner, so other users never download the maintenance code.
const OwnerApp = React.lazy(() => import('./owner/OwnerApp'));

const AdminApp: React.FC = () => {
  const [adminSession, setAdminSession] = useState<AuthenticatedAdminSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);

  const restore = useCallback(async () => {
    setRestoring(true);
    setRestoreFailed(false);
    try {
      setAdminSession(await restoreSuperAdmin());
    } catch (e) {
      console.warn('[authaly:session_restore]', e);
      setRestoreFailed(true);
    } finally {
      setRestoring(false);
    }
  }, []);

  useEffect(() => {
    void restore();
    const { client } = getSupabaseClient();
    // Covers logout in another tab, revocation and expiry.
    const listener = client?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setAdminSession(null);
    });
    return () => listener?.data.subscription.unsubscribe();
  }, [restore]);

  const handleSignOut = async () => {
    await signOutSuperAdmin();
    setAdminSession(null);
  };

  if (restoring) return <p role="status" className="p-6">Restoring your session…</p>;

  if (restoreFailed) {
    return (
      <div role="alert" className="space-y-3 p-6">
        <p>Could not check your session. Check your connection.</p>
        <button type="button" className="font-bold underline" onClick={() => void restore()}>Retry</button>
      </div>
    );
  }

  if (!adminSession || adminSession.assurance !== 'aal2') {
    return <SuperAdminLogin onSuccess={(session) => setAdminSession(session)} />;
  }

  return (
    <SuperAdminDashboard
      adminEmail={adminSession.email}
      onSignOut={handleSignOut}
    />
  );
};

// Administrator console lives under /nexa-*; every other path is the learner app.
// Owner maintenance lives under /owner.
export const App: React.FC = () => {
  const path = window.location.pathname;
  if (/^\/owner(\/|$)/.test(path)) {
    return (
      <React.Suspense fallback={<p role="status" className="p-6">Loading…</p>}>
        <OwnerApp />
      </React.Suspense>
    );
  }
  return path.startsWith('/nexa') ? <AdminApp /> : <StudentApp />;
};
