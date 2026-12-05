export interface RecordedVoiceNote {
  blob: Blob;
  dataUrl: string;
  sizeBytes: number;
  durationSeconds: number;
  mimeType: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode voice note'));
      }
    };
    reader.onerror = () => reject(new Error('FileReader error encoding voice note'));
    reader.readAsDataURL(blob);
  });
}

class VoiceNoteRecorderService {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private startTime = 0;
  private rawStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;

  public async startRecording(): Promise<void> {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') return;

    this.rawStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 24000,
      },
      video: false,
    });

    // Apply Crystal Voice DSP chain so recorded voice notes are ultra-clear and tiny in size
    this.audioContext = new AudioContext({ sampleRate: 24000 });
    const source = this.audioContext.createMediaStreamSource(this.rawStream);

    const highPass = this.audioContext.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 85;

    const deMud = this.audioContext.createBiquadFilter();
    deMud.type = 'peaking';
    deMud.frequency.value = 250;
    deMud.gain.value = -3.0;
    deMud.Q.value = 1.4;

    const presence = this.audioContext.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.gain.value = 4.5;
    presence.Q.value = 1.1;

    const compressor = this.audioContext.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.ratio.value = 4;

    const destination = this.audioContext.createMediaStreamDestination();
    source.connect(highPass);
    highPass.connect(deMud);
    deMud.connect(presence);
    presence.connect(compressor);
    compressor.connect(destination);

    const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(destination.stream, {
      mimeType: preferredMime,
      audioBitsPerSecond: 16000, // 16 kbps Opus = ~120 KB per minute, crystal clear
    });

    this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.startTime = Date.now();
    this.mediaRecorder.start(250);
  }

  public pause(): void {
    if (this.mediaRecorder?.state === 'recording') this.mediaRecorder.pause();
  }

  public resume(): void {
    if (this.mediaRecorder?.state === 'paused') this.mediaRecorder.resume();
  }

  public async stopRecording(): Promise<RecordedVoiceNote> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder) {
        reject(new Error('Recorder is not active.'));
        return;
      }

      const recorder = this.mediaRecorder;
      recorder.onstop = async () => {
        const durationSeconds = Math.max(1, Math.round((Date.now() - this.startTime) / 1000));
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mimeType });

        if (this.rawStream) {
          this.rawStream.getTracks().forEach((track) => track.stop());
          this.rawStream = null;
        }
        if (this.audioContext) {
          void this.audioContext.close();
          this.audioContext = null;
        }
        this.mediaRecorder = null;
        this.chunks = [];

        try {
          const dataUrl = await blobToDataUrl(blob);
          resolve({
            blob,
            dataUrl,
            sizeBytes: blob.size,
            durationSeconds,
            mimeType,
          });
        } catch (err) {
          reject(err);
        }
      };

      recorder.stop();
    });
  }
}

export const voiceNoteRecorder = new VoiceNoteRecorderService();
