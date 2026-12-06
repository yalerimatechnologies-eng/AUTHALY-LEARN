import React from 'react';

// The logo breaks into five frames that fly in, join into the full logo, glow, then scatter again.
export const LogoLoader: React.FC<{ label?: string; light?: boolean }> = ({ label, light }) => (
  <div role="status" aria-label={label ?? 'Loading'} className="flex flex-col items-center gap-4">
    <div className="authaly-logo-frames" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} style={{ ['--i' as string]: i }} />
      ))}
    </div>
    {label && <p className={`text-sm font-semibold ${light ? 'text-white' : 'text-[#0A0D14]'}`}>{label}</p>}
  </div>
);

export default LogoLoader;
