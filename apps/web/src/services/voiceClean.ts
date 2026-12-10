// Noise cancellation for live classes and voice notes.
//
// Two layers:
//  1. The phone's own echo canceller and noise suppressor, asked for in their strongest form.
//  2. A gate that follows the room. It learns how loud the background is and only lets sound through when the
//     speaker is clearly louder than that. A phone lying next to yours, a fan or a street is quieter than a person
//     speaking into the microphone, so it stays out of the class. While this phone is playing someone else's voice,
//     the gate needs the local voice to be louder still, so a speaker next to the microphone cannot talk back into the class.

export type NcMode = 'off' | 'standard' | 'strong';
const KEY = 'authaly.noise.mode';
const EVENT = 'authaly-noise-mode';

export function getNcMode(): NcMode {
  try { const v = localStorage.getItem(KEY); if (v === 'off' || v === 'standard' || v === 'strong') return v; } catch { /* optional */ }
  return 'standard';
}
export function setNcMode(m: NcMode): void {
  try { localStorage.setItem(KEY, m); } catch { /* optional */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* optional */ }
}
export function onNcMode(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

/** Microphone settings. The extra keys are used by Chrome and Android WebView and ignored elsewhere. */
export function micConstraints(forRecording = false): MediaTrackConstraints {
  const on = getNcMode() !== 'off';
  // A recording has nothing playing back into the microphone, so echo cancelling is only a source of artefacts.
  // The phone's own gain control stays off too: it pumps the volume, and the recorder levels the voice itself.
  if (forRecording) return { echoCancellation: false, noiseSuppression: on, autoGainControl: false, channelCount: 1, sampleRate: { ideal: 48000 }, sampleSize: { ideal: 16 }, ...({ voiceIsolation: on } as MediaTrackConstraints) };
  return {
    echoCancellation: on, noiseSuppression: on, autoGainControl: true, channelCount: 1,
    sampleRate: { ideal: 48000 }, sampleSize: { ideal: 16 },
    ...({ voiceIsolation: on, googEchoCancellation: on, googNoiseSuppression: on, googHighpassFilter: on, googTypingNoiseDetection: on } as MediaTrackConstraints),
  };
}

const SETTINGS: Record<Exclude<NcMode, 'off'>, { margin: number; floor: number; refRatio: number }> = {
  standard: { margin: 3.2, floor: 0.004, refRatio: 0.9 },
  strong: { margin: 4.6, floor: 0.008, refRatio: 1.4 },
};

export interface Gate { input: AudioNode; output: AudioNode; stop: () => void; open: () => boolean }

/** `reference` returns how loud the sound playing from this phone is right now (0 to 1), when it is known. */
export function createGate(ctx: AudioContext, reference?: () => number): Gate {
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110; hp.Q.value = 0.707;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7800; lp.Q.value = 0.707;
  const probe = ctx.createAnalyser(); probe.fftSize = 512;
  const out = ctx.createGain(); out.gain.value = 0;
  input.connect(hp); hp.connect(lp); lp.connect(probe); lp.connect(out);

  const buf = new Float32Array(probe.fftSize);
  let floor = 0.003; let isOpen = false; let heldUntil = 0;
  const tick = () => {
    const mode = getNcMode();
    const t = ctx.currentTime;
    if (mode === 'off') { out.gain.setTargetAtTime(1, t, 0.01); isOpen = true; return; }
    probe.getFloatTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i += 1) s += buf[i] * buf[i];
    const level = Math.sqrt(s / buf.length);
    const cfg = SETTINGS[mode];
    // The background level falls quickly and rises slowly, so speech is never taken for background.
    floor = level < floor ? floor * 0.9 + level * 0.1 : Math.min(floor * 1.003, Math.max(level, floor));
    let openAt = Math.max(floor * cfg.margin, cfg.floor);
    const ref = reference ? reference() : 0;
    if (ref > 0.01) openAt = Math.max(openAt, ref * cfg.refRatio * 0.5);
    const now = performance.now();
    if (level > openAt) { isOpen = true; heldUntil = now + 350; }
    else if (isOpen && level < openAt * 0.6 && now > heldUntil) isOpen = false;
    out.gain.setTargetAtTime(isOpen ? 1 : 0, t, isOpen ? 0.008 : 0.09);
  };
  const timer = window.setInterval(tick, 15);
  return { input, output: out, open: () => isOpen, stop: () => { window.clearInterval(timer); try { input.disconnect(); out.disconnect(); } catch { /* already closed */ } } };
}

/** The loudness (0 to 1) of a remote stream, used so a phone does not send back what it is playing. */
export function levelOf(stream: MediaStream | null | undefined): { read: () => number; stop: () => void } {
  if (!stream || stream.getAudioTracks().length === 0) return { read: () => 0, stop: () => {} };
  try {
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
    const b = new Float32Array(an.fftSize);
    return { read: () => { an.getFloatTimeDomainData(b); let s = 0; for (let i = 0; i < b.length; i += 1) s += b[i] * b[i]; return Math.sqrt(s / b.length); }, stop: () => { void ctx.close().catch(() => {}); } };
  } catch { return { read: () => 0, stop: () => {} }; }
}

export interface CleanTrack { track: MediaStreamTrack; stop: () => void }

/** Wraps one microphone track. Falls back to the original track if the browser cannot process it. */
export function cleanTrack(raw: MediaStreamTrack, reference?: () => number): CleanTrack {
  try {
    const ctx = new AudioContext({ sampleRate: 48000 });
    const src = ctx.createMediaStreamSource(new MediaStream([raw]));
    const gate = createGate(ctx, reference);
    const dest = ctx.createMediaStreamDestination();
    src.connect(gate.input); gate.output.connect(dest);
    void ctx.resume().catch(() => {});
    const track = dest.stream.getAudioTracks()[0];
    if (!track) throw new Error('no track');
    return { track, stop: () => { gate.stop(); raw.stop(); track.stop(); void ctx.close().catch(() => {}); } };
  } catch {
    return { track: raw, stop: () => raw.stop() };
  }
}
