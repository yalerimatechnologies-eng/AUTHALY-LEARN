import React from 'react';
import { VoiceNote } from './VoiceNote';

// Plays signed links, local previews and older stored recordings.
export const ChatAudio: React.FC<{ url?: string; seconds?: number }> = ({ url, seconds }) => {
  if (!url) return <span className="text-xs opacity-80">Preparing voice message…</span>;
  if (url.startsWith('storage:')) return <VoiceNote reference={url} seconds={seconds ?? null} />;
  return (
    <audio controls preload="metadata" src={url} className="h-11 w-56 max-w-full">
      <track kind="captions" />
    </audio>
  );
};
