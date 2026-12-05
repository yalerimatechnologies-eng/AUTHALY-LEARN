import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { recitationUrl } from '../services/quranService';

// The recording is fetched only when asked for, to save data.
export const RecitationAudio: React.FC<{ path: string }> = ({ path }) => {
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState('');
  if (url) return <audio controls autoPlay src={url} className="h-11 w-full"><track kind="captions" /></audio>;
  return (
    <div>
      <button type="button" className="flex items-center gap-2 rounded-xl bg-[#F1F5F9] px-4 py-2 text-sm font-bold" onClick={() => recitationUrl(path).then(setUrl, () => setProblem('Could not open the recording.'))}>
        <Play className="h-4 w-4" /> Listen
      </button>
      {problem && <p role="alert" className="text-xs text-red-700">{problem}</p>}
    </div>
  );
};
