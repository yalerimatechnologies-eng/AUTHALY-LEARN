// One-to-many live audio over WebRTC. The database only carries the handshake.
import { getSupabaseClient } from './authService';

const ICE: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};
const POLL_MS = 2000;

interface Signal {
  id: number;
  student_id: string;
  kind: string;
  sdp: string | null;
}

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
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

export async function startHost(
  stream: MediaStream,
  bitrateKbps: () => number,
  onListeners: (count: number) => void
): Promise<() => Promise<void>> {
  const started = await db().rpc('live_start');
  if (started.error) throw new Error(started.error.message);
  const sessionId = started.data as string;
  const peers = new Map<string, RTCPeerConnection>();
  let lastId = 0;
  let busy = false;
  let stopped = false;

  const count = () => onListeners([...peers.values()].filter((p) => p.connectionState === 'connected').length);

  const offerTo = async (studentId: string) => {
    peers.get(studentId)?.close();
    const pc = new RTCPeerConnection(ICE);
    peers.set(studentId, pc);
    pc.onconnectionstatechange = count;
    for (const track of stream.getAudioTracks()) {
      const sender = pc.addTrack(track, stream);
      const params = sender.getParameters();
      if (params.encodings?.length) {
        params.encodings[0].maxBitrate = bitrateKbps() * 1000;
        void sender.setParameters(params).catch(() => undefined);
      }
    }
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (!stopped && peers.get(studentId) === pc) await send(sessionId, studentId, 'offer', pc.localDescription?.sdp);
  };

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      await db().rpc('live_ping', { p_live: true });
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
    peers.forEach((p) => p.close());
    peers.clear();
    onListeners(0);
    await db().rpc('live_ping', { p_live: false });
  };
}

export type ListenState = 'waiting' | 'connecting' | 'live' | 'error';

export function joinLive(
  studentId: string,
  onState: (state: ListenState, detail?: string) => void,
  onStream: (stream: MediaStream) => void
): () => void {
  let pc: RTCPeerConnection | null = null;
  let sessionId = '';
  let joinId = 0;
  let answered = false;
  let since = 0;
  let busy = false;
  let stopped = false;

  const reset = () => {
    pc?.close();
    pc = null;
    joinId = 0;
    answered = false;
  };

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const status = await db().rpc('live_status');
      if (status.error) throw new Error(status.error.message);
      const s = status.data as { live: boolean; sessionId?: string };
      if (!s.live || !s.sessionId) {
        reset();
        onState('waiting');
        return;
      }
      const state = pc?.connectionState;
      const stale = state !== 'connected' && Date.now() - since > 20000;
      if (s.sessionId !== sessionId || !joinId || state === 'failed' || stale) {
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
      const peer = new RTCPeerConnection(ICE);
      pc = peer;
      peer.ontrack = (e) => onStream(e.streams[0] ?? new MediaStream([e.track]));
      peer.onconnectionstatechange = () => {
        if (peer === pc) onState(peer.connectionState === 'connected' ? 'live' : 'connecting');
      };
      await peer.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      await peer.setLocalDescription(await peer.createAnswer());
      await gathered(peer);
      if (!stopped && peer === pc) await send(sessionId, studentId, 'answer', peer.localDescription?.sdp);
    } catch (e) {
      onState('error', e instanceof Error ? e.message : String(e));
      reset();
    } finally {
      busy = false;
    }
  };

  const timer = window.setInterval(() => void tick(), POLL_MS);
  void tick();
  return () => {
    stopped = true;
    window.clearInterval(timer);
    reset();
  };
}
