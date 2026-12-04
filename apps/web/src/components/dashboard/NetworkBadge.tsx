import React from 'react';
import type { NetworkQuality } from '../../services/clientDirectoryService';

const NetworkBadge: React.FC<{ quality: NetworkQuality }> = ({ quality }) => {
  const config: Record<NetworkQuality, { label: string; dot: string; text: string }> = {
    excellent: { label: 'Excellent', dot: 'bg-emerald-500', text: 'text-emerald-700' },
    good: { label: 'Good', dot: 'bg-electric-blue', text: 'text-electric-blue' },
    weak: { label: 'Weak', dot: 'bg-red-500', text: 'text-red-700' },
  };
  const c = config[quality];
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${c.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {c.label}
    </span>
  );
};

export default NetworkBadge;
