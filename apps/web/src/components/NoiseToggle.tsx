import React, { useEffect, useState } from 'react';
import { getNcMode, onNcMode, setNcMode, type NcMode } from '../services/voiceClean';

const LABEL: Record<NcMode, string> = { off: 'Off', standard: 'On', strong: 'Strong' };

// Noise cancellation for this phone's microphone. Applies at once, even during a class.
export const NoiseToggle: React.FC<{ className?: string }> = ({ className }) => {
  const [mode, setMode] = useState<NcMode>(getNcMode());
  useEffect(() => onNcMode(() => setMode(getNcMode())), []);
  return (
    <div role="group" aria-label="Noise cancellation" className={`flex items-center gap-2 text-xs font-semibold ${className ?? ''}`}>
      <span>Noise cancellation</span>
      {(['off', 'standard', 'strong'] as NcMode[]).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => setNcMode(m)}
          className={`min-h-[36px] rounded-full px-3 ${mode === m ? 'bg-[#0055FF] text-white' : 'bg-white/20'}`}>{LABEL[m]}</button>
      ))}
    </div>
  );
};
