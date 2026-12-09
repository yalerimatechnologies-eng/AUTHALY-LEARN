import { createGate, micConstraints, type Gate } from './voiceClean';
import { networkLevel } from './network';
import { startHost } from './liveAudio';
import { currentPerson, VideoRoom } from './videoRoom';
import { getSupabaseClient } from './authService';
import { enterQuiet, leaveQuiet } from './quiet';
import { recordBroadcastSession } from './broadcastHistoryService';
import { recordAuditEvent } from './auditService';
import { noticeDialog } from './dialog';

export interface P2PAudioBroadcastState {
  isBroadcasting: boolean;
  isMuted: boolean;
  activePeerCount: number;
  audioBitrateKbps: number;
  lowDataMode: boolean;
  mode?: 'audio' | 'video';
  cameraOff?: boolean;
  startedAt?: number;
  audioLevel: number;
  roomId: string;
  voiceClarityDsp?: boolean;
}

type StateListener = (state: P2PAudioBroadcastState) => void;

class P2PAudioService {
  private state: P2PAudioBroadcastState = {
    isBroadcasting: false,
    isMuted: false,
    activePeerCount: 0,
    audioBitrateKbps: 24, // 24 kbps Opus, about 31 MB for 3 hours
    lowDataMode: false,
    audioLevel: 0,
    mode: 'audio',
    cameraOff: false,
    roomId: 'authaly-live-hub-main',
    voiceClarityDsp: true,
  };

  private cameraStream: MediaStream | null = null;
  private listeners: Set<StateListener> = new Set();
  private mediaStream: MediaStream | null = null;
  private processedStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gate: Gate | null = null;
  private levelInterval: number | null = null;
  private stopHost: (() => Promise<void>) | null = null;
  private room: VideoRoom | null = null;
  private quiet = false;
  private broadcastStartedAt: string | null = null;
  private peakPeerCount = 0;

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = { ...this.state };
    this.listeners.forEach((listener) => listener(snapshot));
  }

  public previewStream(): MediaStream | null {
    return this.cameraStream;
  }

  /** The live video room while a video class is on (everyone sees everyone). */
  public getRoom(): VideoRoom | null {
    return this.room;
  }

  public toggleCamera(): void {
    if (!this.cameraStream) return;
    this.state.cameraOff = !this.state.cameraOff;
    this.cameraStream.getVideoTracks().forEach((t) => { t.enabled = !this.state.cameraOff; });
    if (this.room) void this.room.setCamera(!this.state.cameraOff);
    this.notify();
  }

  // A video class is a room where every person can be seen and heard. Audio classes keep the lighter one-to-many path.
  private async startRoom(): Promise<() => Promise<void>> {
    const { client } = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const begun = await client.rpc('live_begin', { p_mode: 'video' });
    if (begun.error) throw new Error(begun.error.message);
    const sessionId = begun.data as string;
    const who = await currentPerson();
    const room = new VideoRoom({
      sessionId,
      self: { id: who.id, name: who.name, role: 'admin', camera: true, mic: true, soundOnly: false },
      audio: this.processedStream?.getAudioTracks()[0] ?? null,
      video: this.cameraStream?.getVideoTracks()[0] ?? null,
    });
    await room.start();
    this.room = room;
    room.onChange(() => {
      const n = room.connectedCount();
      if (n !== this.state.activePeerCount) {
        this.state.activePeerCount = n;
        this.peakPeerCount = Math.max(this.peakPeerCount, n);
        this.notify();
      }
    });
    const ping = window.setInterval(() => { void client.rpc('live_ping', { p_live: true }); }, 3000);
    void client.rpc('live_ping', { p_live: true });
    // A phone that wakes up or regains signal says so at once instead of waiting for the next tick.
    const beat = () => { if (document.visibilityState === 'visible') void client.rpc('live_ping', { p_live: true }); };
    document.addEventListener('visibilitychange', beat);
    window.addEventListener('online', beat);
    window.addEventListener('pageshow', beat);
    return async () => {
      window.clearInterval(ping);
      document.removeEventListener('visibilitychange', beat);
      window.removeEventListener('online', beat);
      window.removeEventListener('pageshow', beat);
      room.leave();
      this.room = null;
      await client.rpc('live_ping', { p_live: false });
    };
  }

  public async startBroadcast(mode: 'audio' | 'video' = 'audio'): Promise<void> {
    if (this.state.isBroadcasting) return;
    if (networkLevel() === 'slow') {
      this.state.lowDataMode = true;
      this.state.audioBitrateKbps = 16;
    }
    // Small picture: each student receives a separate copy from this phone.
    this.cameraStream = mode === 'video'
      ? await navigator.mediaDevices.getUserMedia({ video: networkLevel() === 'slow' ? { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 15 }, facingMode: 'user' } : { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 }, facingMode: 'user' } })
      : null;
    this.cameraStream?.getVideoTracks().forEach((t) => { t.contentHint = 'motion'; });
    this.state.mode = mode;
    this.state.cameraOff = false;

    // 24 kHz Super-Wideband speech capture with hardware echo/noise cancellation
    const rawStream = await navigator.mediaDevices.getUserMedia({
      audio: micConstraints(),
      video: false,
    }).catch((e: unknown) => {
      this.cameraStream?.getTracks().forEach((t) => t.stop());
      this.cameraStream = null;
      throw e;
    });

    this.mediaStream = rawStream;
    this.audioContext = new AudioContext({ sampleRate: 48000 });
    const source = this.audioContext.createMediaStreamSource(rawStream);

    // Stage 1: 85 Hz High-Pass Butterworth Filter (removes mic rumble, wind & plosives)
    const highPass = this.audioContext.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 100;
    highPass.Q.value = 0.707;

    // Stage 2: 250 Hz De-Mud Filter (eliminates boxy low-mid resonance for clean speech)
    const deMud = this.audioContext.createBiquadFilter();
    deMud.type = 'peaking';
    deMud.frequency.value = 250;
    deMud.gain.value = -3.0;
    deMud.Q.value = 1.4;

    // Stage 3: 3.2 kHz Vocal Presence & Articulation Boost (crystal-clear consonant definition)
    const presenceBoost = this.audioContext.createBiquadFilter();
    presenceBoost.type = 'peaking';
    presenceBoost.frequency.value = 3200;
    presenceBoost.gain.value = 3;
    presenceBoost.Q.value = 1.1;

    // Stage 4: 6.5 kHz High-Shelf Air Filter (natural studio clarity even at low bitrates)
    const airShelf = this.audioContext.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = 6500;
    airShelf.gain.value = 0; // boosting highs also boosts hiss

    // Stage 5: Broadcast Speech Compressor/Limiter (consistent volume when speaking softly or loudly)
    const compressor = this.audioContext.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;

    // Stage 6: Clean Makeup Gain
    const makeupGain = this.audioContext.createGain();
    makeupGain.gain.value = 1.2;

    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 64;

    const destination = this.audioContext.createMediaStreamDestination();

    // Connect the Crystal Voice DSP chain
    source.connect(highPass);
    highPass.connect(deMud);
    deMud.connect(presenceBoost);
    presenceBoost.connect(airShelf);
    airShelf.connect(compressor);
    compressor.connect(makeupGain);
    // Noise gate: keeps a nearby phone, a fan or the street out of the class.
    this.gate = createGate(this.audioContext);
    makeupGain.connect(this.gate.input);
    this.gate.output.connect(this.analyser);
    this.gate.output.connect(destination);

    this.processedStream = destination.stream;

    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    this.levelInterval = window.setInterval(() => {
      if (!this.analyser || this.state.isMuted) {
        if (this.state.audioLevel !== 0) {
          this.state.audioLevel = 0;
          this.notify();
        }
        return;
      }
      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i += 1) {
        sum += dataArray[i];
      }
      const average = sum / dataArray.length;
      this.state.audioLevel = Math.min(100, Math.round((average / 128) * 100));
      this.notify();
    }, 100);

    try {
      await this.audioContext.resume();
      this.peakPeerCount = 0;
      if (mode === 'video') this.stopHost = await this.startRoom();
      else this.stopHost = await startHost(
        this.processedStream,
        this.cameraStream?.getVideoTracks()[0] ?? null,
        () => this.state.audioBitrateKbps,
        (count) => {
          this.state.activePeerCount = count;
          this.peakPeerCount = Math.max(this.peakPeerCount, count);
          this.notify();
        }
      );
    } catch (e) {
      await this.releaseAudio();
      void noticeDialog({ title: 'The class could not start', message: e instanceof Error ? e.message : String(e), tone: 'error' });
      return;
    }

    this.broadcastStartedAt = new Date().toISOString();
    if (!this.quiet) { this.quiet = true; enterQuiet(); }
    this.state.isBroadcasting = true;
    this.state.startedAt = Date.now();
    this.state.isMuted = false;
    this.notify();

    await recordAuditEvent(
      'broadcast',
      'Started Crystal-Voice Live Audio Broadcast',
      `Room: ${this.state.roomId} at ${this.state.audioBitrateKbps} kbps Opus (20.6 MB / 3 Hours)`
    );
  }

  private async releaseAudio(): Promise<void> {
    if (this.levelInterval) {
      clearInterval(this.levelInterval);
      this.levelInterval = null;
    }
    this.gate?.stop();
    this.gate = null;
    this.cameraStream?.getTracks().forEach((track) => track.stop());
    this.cameraStream = null;
    this.mediaStream?.getTracks().forEach((track) => track.stop());
    this.mediaStream = null;
    this.processedStream?.getTracks().forEach((track) => track.stop());
    this.processedStream = null;
    if (this.audioContext) {
      await this.audioContext.close();
      this.audioContext = null;
    }
  }

  public toggleMute(): void {
    if (!this.mediaStream) return;
    const nextMuted = !this.state.isMuted;
    this.mediaStream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    if (this.processedStream) {
      this.processedStream.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    this.state.isMuted = nextMuted;
    this.room?.setMic(!nextMuted);
    if (nextMuted) {
      this.state.audioLevel = 0;
    }
    this.notify();
  }

  public toggleLowDataMode(): void {
    this.state.lowDataMode = !this.state.lowDataMode;
    // 16 kbps (20.6 MB / 3 hrs) vs 24 kbps HD Crystal (30.9 MB / 3 hrs — still well under 50 MB!)
    this.state.audioBitrateKbps = this.state.lowDataMode ? 16 : 24;
    this.notify();
  }

  public async stopBroadcast(): Promise<void> {
    const startedAt = this.broadcastStartedAt;
    const endedAt = new Date().toISOString();
    const peakPeers = this.peakPeerCount;
    const bitrate = this.state.audioBitrateKbps;
    const roomId = this.state.roomId;

    await this.stopHost?.();
    this.stopHost = null;
    if (this.quiet) { this.quiet = false; leaveQuiet(); }
    await this.releaseAudio();

    this.state.isBroadcasting = false;
    this.state.startedAt = undefined;
    this.state.isMuted = false;
    this.state.audioLevel = 0;
    this.state.activePeerCount = 0;
    this.broadcastStartedAt = null;
    this.notify();

    if (startedAt) {
      const durationSeconds = Math.max(
        1,
        Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000)
      );
      await recordBroadcastSession({
        roomId,
        startedAt,
        endedAt,
        durationSeconds,
        averageBitrateKbps: bitrate,
        peakPeerCount: peakPeers,
      });
      await recordAuditEvent(
        'broadcast',
        'Completed Live Audio Broadcast',
        `Duration: ${Math.max(1, Math.round(durationSeconds / 60))} min | Peak peers: ${peakPeers}`
      );
    }
  }
}

export const p2pAudio = new P2PAudioService();
