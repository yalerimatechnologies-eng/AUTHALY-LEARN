import React, { useState } from 'react';
import { resolveVoice } from '../services/voiceStorage';

// Downloads only when asked, to save data.
export const VoiceNote: React.FC<{ reference: string; seconds: number | null }> = ({ reference, seconds }) => {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState('');

  const load = async () => {
    setStatus('Loading…');
    try {
      setUrl(await resolveVoice(reference));
      setStatus('');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  };

  const length = seconds ? ` (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})` : '';
  if (url) return <audio controls autoPlay src={url} className="w-full" />;
  return (
    <div className="space-y-1">
      <button type="button" className="text-sm font-bold text-electric-blue" onClick={() => void load()}>Play voice note{length}</button>
      {status && <p role="status" className="text-xs text-slate-500">{status}</p>}
    </div>
  );
};
