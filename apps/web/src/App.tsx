import React, { useState } from 'react';
import { SuperAdminLogin, type AuthenticatedAdminSession } from './pages/SuperAdminLogin';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { signOutSuperAdmin } from './services/authService';

export const App: React.FC = () => {
  const [adminSession, setAdminSession] = useState<AuthenticatedAdminSession | null>(null);

  const handleSignOut = async () => {
    await signOutSuperAdmin();
    setAdminSession(null);
  };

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
