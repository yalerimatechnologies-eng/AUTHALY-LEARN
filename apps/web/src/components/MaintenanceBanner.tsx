import React from 'react';
import { Wrench } from 'lucide-react';
import { useSiteConfig } from '../services/siteConfig';

// Shows the notice the owner published. Nothing is shown when maintenance is off.
export const MaintenanceBanner: React.FC = () => {
  const { maintenance } = useSiteConfig();
  if (!maintenance.on) return null;
  return (
    <div role="status" className="flex items-start gap-2 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800">
      <Wrench className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{maintenance.message}</span>
    </div>
  );
};

export default MaintenanceBanner;
