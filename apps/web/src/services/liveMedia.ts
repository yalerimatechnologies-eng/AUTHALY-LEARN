import { networkLevel } from './network';
import { cleanTrack, micConstraints } from './voiceClean';

export interface LocalMedia { audio: MediaStreamTrack | null; video: MediaStreamTrack | null; problem: string; stopAudio?: () => void }

// Asks for the microphone and camera separately, so a refused camera never costs the person their sound.
export async function getLocalMedia(wantVideo: boolean): Promise<LocalMedia> {
  const out: LocalMedia = { audio: null, video: null, problem: '' };
  if (!navigator.mediaDevices?.getUserMedia) return { ...out, problem: 'This phone or browser cannot use the camera or microphone.' };
  try {
    const a = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
    const raw = a.getAudioTracks()[0] ?? null;
    if (raw) { const c = cleanTrack(raw); out.audio = c.track; out.stopAudio = c.stop; }
  } catch { out.problem = 'The microphone is blocked. You can listen, but others cannot hear you.'; }
  if (wantVideo) {
    try {
      const slow = networkLevel() === 'slow';
      const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: slow ? 320 : 640 }, height: { ideal: slow ? 240 : 360 }, frameRate: { ideal: slow ? 12 : 20, max: 24 } } });
      out.video = v.getVideoTracks()[0] ?? null;
      if (out.video) out.video.contentHint = 'motion';
    } catch { out.problem = `${out.problem} The camera is blocked, so you join with sound only.`.trim(); }
  }
  return out;
}
