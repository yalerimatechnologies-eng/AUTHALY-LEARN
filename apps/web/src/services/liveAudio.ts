// One-to-many live class over WebRTC. The database only carries the handshake.
// Each student link can also carry that student's voice back, played only with the teacher's permission.
import { getSupabaseClient } from './authService';
import { networkLevel } from './network';
import { loadIceServers } from './iceServers';

const ICE: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};
// Relay servers are added when the owner has set one up, so students on networks that block direct links can still join.
let relayOk = false;
const refreshIce = async (): Promise<void> => { const set = await loadIceServers(); ICE.iceServers = set.servers; relayOk = set.relay; };
const POLL_MS = 2000;
// Picture quality follows the teacher's network. A weak network keeps the picture small so the voice stays clear.
const videoBits = () => (networkLevel() === 'slow' ? 150_000 : 400_000);

// Opus settings that make speech clearer on poor networks: lost packets are repaired. Silence-skipping (DTX) is off, because it clips soft words.
function clearVoice(sdp: string | undefined): string {
  if (!sdp) return '';
  return sdp.replace(/a=fmtp:(\d+) ([^\r\n]*)/g, (line, pt: string, params: string) => {
    if (!new RegExp(`a=rtpmap:${pt} opus`, 'i').test(sdp)) return line;
    const extra = ['useinbandfec=1', 'stereo=0', 'maxaveragebitrate=48000', 'maxplaybackrate=48000', 'minptime=10'].filter((p) => !params.includes(p.split('=')[0]));
    return `a=fmtp:${pt} ${[params, ...extra].join(';')}`;
  });
}

export type LiveMode = 'audio' | 'video';
export interface LiveInfo { live: boolean; stale?: boolean; sessionId?: string; mode?: LiveMode; speak?: boolean; locked?: boolean }

interface Signal { id: number; student_id: string; kind: string; sdp: string | null }

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

export async function liveStatus(): Promise<LiveInfo> {
  const { data, error } = await db().rpc('live_status');
  if (error) throw new Error(error.message);
  return data as LiveInfo;
}

// Waits for network candidates so one message carries the whole description.
function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = () => resolve();
    window.setTimeout(done, 3000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') done();
    });
  });
}

async function send(sessionId: string, studentId: string, kind: string, sdp?: string): Promise<number> {
  const { data, error } = await db()
    .from('live_signals')
    .insert({ session_id: sessionId, student_id: studentId, kind, sdp: sdp ?? null })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return (data as { id: number }).id;
}

function limit(sender: RTCRtpSender, maxBitrate: number): void {
  const params = sender.getParameters();
  if (!params.encodings?.length) return;
  params.encodings[0].maxBitrate = maxBitrate;
  void sender.setParameters(params).catch(() => undefined);
}

export async function startHost(
  stream: MediaStream,
  video: MediaStreamTrack | null,
  bitrateKbps: () => number,
  onListeners: (count: number) => void
): Promise<() => Promise<void>> {
  await refreshIce();
  const started = await db().rpc('live_begin', { p_mode: video ? 'video' : 'audio' });
  if (started.error) throw new Error(started.error.message);
  const sessionId = started.data as string;
  const peers = new Map<string, RTCPeerConnection>();
  const voices = new Map<string, HTMLAudioElement>();
  const outgoing = new MediaStream([...stream.getAudioTracks(), ...(video ? [video] : [])]);
  let allowed = new Set<string>();
  let lastId = 0;
  let busy = false;
  let stopped = false;

  const count = () => onListeners([...peers.values()].filter((p) => p.connectionState === 'connected').length);

  const silence = (studentId: string) => {
    const el = voices.get(studentId);
    if (el) el.srcObject = null;
    voices.delete(studentId);
  };

  const offerTo = async (studentId: string) => {
    peers.get(studentId)?.close();
    silence(studentId);
    const pc = new RTCPeerConnection(ICE);
    peers.set(studentId, pc);
    pc.onconnectionstatechange = count;
    pc.ontrack = (e) => {
      if (e.track.kind !== 'audio') return;
      const el = new Audio();
      el.autoplay = true;
      el.muted = !allowed.has(studentId);
      el.srcObject = new MediaStream([e.track]);
      void el.play().catch(() => undefined);
      voices.set(studentId, el);
    };
    for (const track of outgoing.getTracks()) {
      const audio = track.kind === 'audio';
      const { sender } = pc.addTransceiver(track, { direction: audio ? 'sendrecv' : 'sendonly', streams: [outgoing] });
      limit(sender, audio ? bitrateKbps() * 1000 : videoBits());
    }
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (!stopped && peers.get(studentId) === pc) await send(sessionId, studentId, 'offer', clearVoice(pc.localDescription?.sdp));
  };

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      await db().rpc('live_ping', { p_live: true });
      const hands = await db().rpc('live_hand_queue');
      if (!hands.error) {
        allowed = new Set(((hands.data ?? []) as Array<{ user_id: string; allowed: boolean }>).filter((h) => h.allowed).map((h) => h.user_id));
        voices.forEach((el, id) => {
          el.muted = !allowed.has(id);
          if (!el.muted && el.paused) void el.play().catch(() => undefined);
        });
      }
      const { data, error } = await db()
        .from('live_signals')
        .select('id, student_id, kind, sdp')
        .eq('session_id', sessionId)
        .gt('id', lastId)
        .in('kind', ['join', 'answer'])
        .order('id');
      if (error) throw new Error(error.message);
      for (const s of (data ?? []) as Signal[]) {
        lastId = s.id;
        if (s.kind === 'join') {
          void offerTo(s.student_id).catch((e) => console.warn('[authaly:live_offer]', e));
        } else {
          const pc = peers.get(s.student_id);
          if (pc?.signalingState === 'have-local-offer' && s.sdp) {
            await pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }).catch((e) => console.warn('[authaly:live_answer]', e));
          }
        }
      }
      count();
    } catch (e) {
      console.warn('[authaly:live_host]', e);
    } finally {
      busy = false;
    }
  };

  const timer = window.setInterval(() => void tick(), POLL_MS);
  return async () => {
    stopped = true;
    window.clearInterval(timer);
    [...voices.keys()].forEach(silence);
    peers.forEach((p) => p.close());
    peers.clear();
    onListeners(0);
    await db().rpc('live_ping', { p_live: false });
  };
}

export type ListenState = 'waiting' | 'connecting' | 'live' | 'error';

export interface Listener {
  leave: () => void;
  /** Send (or stop sending) the student's microphone. The teacher hears it only if allowed. */
  setMic: (track: MediaStreamTrack | null) => void;
}

export function joinLive(
  studentId: string,
  audioOnly: boolean,
  onState: (state: ListenState, detail?: string) => void,
  onStream: (stream: MediaStream) => void,
  onInfo: (info: LiveInfo) => void
): Listener {
  let pc: RTCPeerConnection | null = null;
  let talk: RTCRtpSender | null = null;
  let mic: MediaStreamTrack | null = null;
  let sessionId = '';
  let joinId = 0;
  let answered = false;
  let since = 0;
  let tries = 0;
  let busy = false;
  let offAt = 0;
  let stopped = false;

  const reset = () => {
    pc?.close();
    pc = null;
    talk = null;
    joinId = 0;
    answered = false;
  };

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const s = await liveStatus();
      onInfo(s);
      if (!s.live || !s.sessionId) {
        // One missed report from the teacher's phone must not cut the sound. Only a lasting "ended" does.
        if (!offAt) offAt = Date.now();
        if (Date.now() - offAt > 20000) { reset(); onState('waiting'); }
        return;
      }
      offAt = 0;
      const state = pc?.connectionState;
      // Weak networks get longer before a retry.
      const stale = state !== 'connected' && Date.now() - since > (networkLevel() === 'slow' ? 45000 : 25000);
      if (s.sessionId !== sessionId || !joinId || state === 'failed' || stale) {
        // A first attempt that did not connect means the direct route is blocked, so the next one uses the relay only.
        tries = s.sessionId === sessionId && joinId ? tries + 1 : 0;
        reset();
        sessionId = s.sessionId;
        since = Date.now();
        onState('connecting');
        joinId = await send(sessionId, studentId, 'join');
        return;
      }
      if (state === 'connected') since = Date.now();
      if (answered) return;
      const { data, error } = await db()
        .from('live_signals')
        .select('id, student_id, kind, sdp')
        .eq('session_id', sessionId)
        .eq('kind', 'offer')
        .gt('id', joinId)
        .order('id', { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      const offer = ((data ?? []) as Signal[])[0];
      if (!offer?.sdp) return;
      answered = true;
      await refreshIce();
      if (stopped) return;
      const peer = new RTCPeerConnection(relayOk && tries >= 1 ? { ...ICE, iceTransportPolicy: 'relay' } : ICE);
      pc = peer;
      peer.ontrack = (e) => onStream(e.streams[0] ?? new MediaStream([e.track]));
      peer.onconnectionstatechange = () => {
        if (peer === pc) onState(peer.connectionState === 'connected' ? 'live' : 'connecting');
      };
      await peer.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      for (const t of peer.getTransceivers()) {
        if (t.receiver.track.kind === 'audio') {
          t.direction = 'sendrecv';
          talk = t.sender;
          await talk.replaceTrack(mic);
        } else if (audioOnly) {
          t.direction = 'inactive'; // the teacher then sends no video to this phone
        }
      }
      await peer.setLocalDescription(await peer.createAnswer());
      await gathered(peer);
      if (!stopped && peer === pc) await send(sessionId, studentId, 'answer', clearVoice(peer.localDescription?.sdp));
    } catch (e) {
      onState('error', e instanceof Error ? e.message : String(e));
      reset();
    } finally {
      busy = false;
    }
  };

  const timer = window.setInterval(() => void tick(), POLL_MS);
  void tick();
  return {
    leave: () => {
      stopped = true;
      window.clearInterval(timer);
      reset();
    },
    setMic: (track) => {
      mic = track;
      void talk?.replaceTrack(track).catch((e) => console.warn('[authaly:live_mic]', e));
    },
  };
}
