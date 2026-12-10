import { networkLevel } from './network';
import { enterQuiet, leaveQuiet } from './quiet';
import { micConstraints } from './voiceClean';

export interface RecordedVoiceNote {
  blob: Blob;
  sizeBytes: number;
  durationSeconds: number;
  mimeType: string;
}

export type RecorderState = 'idle' | 'recording' | 'paused';

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone permission was denied. Allow microphone access in your browser settings and try again.';
  }
  if (name === 'NotFoundError') return 'No microphone was found on this device.';
  if (name === 'NotReadableError') return 'The microphone is in use by another application.';
  if (typeof MediaRecorder === 'undefined') return 'Voice recording is not supported in this browser.';
  return 'Could not start recording.';
}

class VoiceNoteRecorderService {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private rawStream: MediaStream | null = null;
  private quiet = false;
  private audioContext: AudioContext | null = null;
  private segmentStart = 0;
  private accumulatedMs = 0;
  private state: RecorderState = 'idle';

  public getState(): RecorderState {
    return this.state;
  }

  public elapsedSeconds(): number {
    const running = this.state === 'recording' ? Date.now() - this.segmentStart : 0;
    return Math.floor((this.accumulatedMs + running) / 1000);
  }

  public async startRecording(): Promise<void> {
    if (this.state !== 'idle') return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('unsupported');
    }

    this.rawStream = await navigator.mediaDevices.getUserMedia({
      audio: micConstraints(true),
      video: false,
    });

    let recordStream: MediaStream = this.rawStream;
    try {
      // Voice clean-up chain; falls back to the raw stream if the browser refuses it.
      const ctx = new AudioContext({ sampleRate: 48000 });
      const source = ctx.createMediaStreamSource(this.rawStream);
      // Clean, natural voice: remove rumble, level it gently, never clip. No gate, so no word is ever cut at its start.
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 80;
      highPass.Q.value = 0.707;
      const leveller = ctx.createDynamicsCompressor();
      leveller.threshold.value = -26; leveller.knee.value = 24; leveller.ratio.value = 3; leveller.attack.value = 0.008; leveller.release.value = 0.22;
      const makeup = ctx.createGain();
      makeup.gain.value = 1.9;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.1;
      const destination = ctx.createMediaStreamDestination();
      source.connect(highPass);
      highPass.connect(leveller);
      leveller.connect(makeup);
      makeup.connect(limiter);
      limiter.connect(destination);
      this.audioContext = ctx;
      recordStream = destination.stream;
    } catch {
      this.audioContext = null;
    }

    const mimeType = pickMimeType();
    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(recordStream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: networkLevel() === 'slow' ? 32000 : 96000,
    });
    this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    };

    this.accumulatedMs = 0;
    this.segmentStart = Date.now();
    this.mediaRecorder.start(1000);
    this.state = 'recording';
    if (!this.quiet) { this.quiet = true; enterQuiet(); }
  }

  public pause(): void {
    if (this.state !== 'recording' || !this.mediaRecorder) return;
    this.mediaRecorder.pause();
    this.accumulatedMs += Date.now() - this.segmentStart;
    this.state = 'paused';
  }

  public resume(): void {
    if (this.state !== 'paused' || !this.mediaRecorder) return;
    this.mediaRecorder.resume();
    this.segmentStart = Date.now();
    this.state = 'recording';
  }

  public async stopRecording(): Promise<RecordedVoiceNote> {
    const recorder = this.mediaRecorder;
    if (!recorder || this.state === 'idle') throw new Error('Recorder is not active.');
    if (this.state === 'recording') this.accumulatedMs += Date.now() - this.segmentStart;
    const totalMs = this.accumulatedMs;

    return new Promise<RecordedVoiceNote>((resolve) => {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        this.release();
        resolve({
          blob,
          sizeBytes: blob.size,
          durationSeconds: Math.max(1, Math.round(totalMs / 1000)),
          mimeType,
        });
      };
      recorder.stop();
    });
  }

  /** Discard the current recording without producing a note. */
  public cancel(): void {
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
    this.release();
  }

  private release(): void {
    if (this.quiet) { this.quiet = false; leaveQuiet(); }
    if (this.rawStream) {
      this.rawStream.getTracks().forEach((t) => t.stop());
      this.rawStream = null;
    }
    if (this.audioContext) {
      void this.audioContext.close();
      this.audioContext = null;
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.accumulatedMs = 0;
    this.state = 'idle';
  }
}

export const voiceNoteRecorder = new VoiceNoteRecorderService();
