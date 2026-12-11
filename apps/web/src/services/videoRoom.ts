// Live video class where everybody can see and hear everybody.
// Every person connects straight to every other person (a "mesh"). The database only carries the hello and the
// network handshake, through one small live channel. The board travels over the same private links as the video.
// Honest limits: a mesh suits small classes. Each added person adds load to every phone, so picture quality drops
// automatically as the room fills, and later joiners may be asked to use sound only.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from './authService';
import { networkLevel } from './network';
import { loadIceServers } from './iceServers';

export type RoomRole = 'admin' | 'teacher' | 'student';
export interface Person { id: string; name: string; role: RoomRole; camera: boolean; mic: boolean; soundOnly: boolean; screen?: boolean }
export interface Tile { person: Person; self: boolean; stream: MediaStream | null; link: RTCPeerConnectionState | 'self' }
export interface BoardMessage { k: string; [key: string]: unknown }

export const MAX_VIDEO = 6;
export const privileged = (r: RoomRole) => r === 'admin' || r === 'teacher';

type Wire = { t: 'hello' | 'offer' | 'answer' | 'ice' | 'bye' | 'state'; from: string; to?: string; reply?: boolean; d?: unknown };
interface Link {
  id: string;
  pc: RTCPeerConnection;
  polite: boolean;
  making: boolean;
  stream: MediaStream;
  channel: RTCDataChannel;
  sendersVideo: RTCRtpSender | null;
  lostAt: number;
  born: number;
  bytes: number;
  flowAt: number;
}

export interface RoomOptions { sessionId: string; self: Person; audio: MediaStreamTrack | null; video: MediaStreamTrack | null; onNotice?: (text: string) => void }

export class VideoRoom {
  private readonly opts: RoomOptions;
  private readonly seen = new Map<string, number>();
  private readonly links = new Map<string, Link>();
  private readonly people = new Map<string, Person>();
  private readonly listeners = new Set<() => void>();
  private readonly boardListeners = new Set<(from: Person, m: BoardMessage) => void>();
  private readonly boardOpenListeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;
  private clientRef: SupabaseClient | null = null;
  private audioTrack: MediaStreamTrack | null;
  private videoTrack: MediaStreamTrack | null;
  private localMedia: MediaStream | null = null;
  private screenTrack: MediaStreamTrack | null = null;
  private cameraBefore = false;
  private saver = false;
  private stopped = false;
  private timers: number[] = [];
  private bytes = 0;
  private lastBytes = new Map<string, number>();
  private me: Person;
  /** Whether students may draw on the board. Only an administrator or teacher can change it. */
  public studentsMayDraw = false;
  public boardOpen = false;
  public notice = '';
  /** True when other people are here but no link has opened for a while. The screen then offers Try again. */
  public stuck = false;
  /** Whether a relay server is available for people whose network blocks direct links. */
  public relay = false;
  private ice: RTCIceServer[] = [];
  private fails = new Map<string, number>();
  private startedAt = 0;
  private linkNotice = '';

  constructor(opts: RoomOptions) {
    this.opts = opts;
    this.me = { ...opts.self, camera: Boolean(opts.video), mic: Boolean(opts.audio) };
    this.audioTrack = opts.audio;
    this.videoTrack = opts.video;
    this.localMedia = opts.video ? new MediaStream([opts.video]) : null;
    this.saver = networkLevel() === 'slow';
    this.people.set(this.me.id, this.me);
  }

  // ---------- public ----------
  get self(): Person { return this.me; }
  get dataSaver(): boolean { return this.saver; }
  get usedBytes(): number { return this.bytes; }

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  onBoard(fn: (from: Person, m: BoardMessage) => void): () => void { this.boardListeners.add(fn); return () => { this.boardListeners.delete(fn); }; }
  onBoardOpen(fn: () => void): () => void { this.boardOpenListeners.add(fn); return () => { this.boardOpenListeners.delete(fn); }; }

  tiles(): Tile[] {
    const out: Tile[] = [{ person: this.me, self: true, stream: this.localMedia, link: 'self' }];
    this.people.forEach((p, id) => {
      if (id === this.me.id) return;
      const link = this.links.get(id);
      out.push({ person: p, self: false, stream: link?.stream ?? null, link: link?.pc.connectionState ?? 'new' });
    });
    return out;
  }
  connectedCount(): number { return [...this.links.values()].filter((l) => l.pc.connectionState === 'connected').length; }
  personById(id: string): Person | undefined { return this.people.get(id); }
  mayDraw(p: Person): boolean { return privileged(p.role) || this.studentsMayDraw; }

  async start(): Promise<void> {
    const { client, configError } = getSupabaseClient();
    if (!client) throw new Error(configError ?? 'Supabase is not configured.');
    this.clientRef = client;
    const ice = await loadIceServers();
    this.ice = ice.servers;
    this.relay = ice.relay;
    this.startedAt = Date.now();
    const ch = client.channel(`authaly-room-${this.opts.sessionId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'w' }, ({ payload }) => { const m = payload as Wire | null; if (m) void this.onWire(m); });
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(() => reject(new Error('Could not reach the class. Check your internet.')), 12000);
      ch.subscribe((status: string) => {
        if (status === 'SUBSCRIBED') { window.clearTimeout(t); resolve(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { window.clearTimeout(t); reject(new Error('Could not reach the class. Check your internet.')); }
      });
    });
    this.channel = ch;
    this.wire({ t: 'hello', from: this.me.id, d: this.me });
    // Everyone is told once about the room size, so late joiners on a full room start with sound only.
    this.timers.push(window.setTimeout(() => this.settle(), 1800));
    this.timers.push(window.setInterval(() => void this.measure(), 4000));
    this.timers.push(window.setInterval(() => this.sweep(), 5000));
    window.addEventListener('pagehide', this.onHide);
    document.addEventListener('visibilitychange', this.onShow);
    this.emit();
  }

  leave(): void {
    if (this.screenTrack) { this.screenTrack.onended = null; this.screenTrack.stop(); this.screenTrack = null; }
    if (this.stopped) return;
    this.stopped = true;
    this.bye();
    window.removeEventListener('pagehide', this.onHide);
    document.removeEventListener('visibilitychange', this.onShow);
    this.timers.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); });
    this.links.forEach((l) => { l.channel.close(); l.pc.close(); });
    this.links.clear();
    if (this.channel && this.clientRef) void this.clientRef.removeChannel(this.channel);
    this.channel = null;
    this.listeners.clear();
    this.boardListeners.clear();
  }

  setMic(on: boolean): void {
    if (this.audioTrack) this.audioTrack.enabled = on;
    this.me = { ...this.me, mic: on && Boolean(this.audioTrack) };
    this.people.set(this.me.id, this.me);
    this.wire({ t: 'state', from: this.me.id, d: this.me });
    this.emit();
  }

  /** Turns the camera on or off. When off, no picture is sent and no data is used for it. */
  async setCamera(on: boolean, camera?: MediaStreamTrack | null): Promise<void> {
    if (this.screenTrack) return;
    if (on && !this.videoTrack && camera) { this.videoTrack = camera; this.localMedia = new MediaStream([camera]); }
    if (on && this.videoTrack) this.videoTrack.enabled = true;
    if (!on && this.videoTrack) this.videoTrack.enabled = false;
    const track = on ? this.videoTrack : null;
    for (const l of this.links.values()) { if (l.sendersVideo) await l.sendersVideo.replaceTrack(track).catch(() => undefined); }
    this.me = { ...this.me, camera: on && Boolean(this.videoTrack) };
    this.people.set(this.me.id, this.me);
    this.wire({ t: 'state', from: this.me.id, d: this.me });
    this.applyQuality();
    this.emit();
  }
  hasCameraTrack(): boolean { return Boolean(this.videoTrack); }

  // ---------- sharing the screen ----------
  /** Phone browsers inside an app usually cannot share a screen. Computers can. */
  static canShareScreen(): boolean {
    return typeof navigator !== 'undefined' && Boolean((navigator.mediaDevices as { getDisplayMedia?: unknown } | undefined)?.getDisplayMedia);
  }
  get sharing(): boolean { return Boolean(this.screenTrack); }
  private outgoing(): MediaStreamTrack | null { return this.screenTrack ?? (this.me.camera ? this.videoTrack : null); }
  async startScreen(): Promise<void> {
    if (this.screenTrack) return;
    const md = navigator.mediaDevices as { getDisplayMedia?: (c: unknown) => Promise<MediaStream> };
    if (!md?.getDisplayMedia) throw new Error('This phone or browser cannot share its screen. Use a computer.');
    const stream = await md.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('No screen was chosen.');
    this.cameraBefore = this.me.camera;
    this.screenTrack = track;
    track.onended = () => { void this.stopScreen(); };
    this.localMedia = new MediaStream([track]);
    for (const l of this.links.values()) { if (l.sendersVideo) await l.sendersVideo.replaceTrack(track).catch(() => undefined); }
    this.me = { ...this.me, camera: true, screen: true };
    this.people.set(this.me.id, this.me);
    this.wire({ t: 'state', from: this.me.id, d: this.me });
    this.applyQuality();
    this.emit();
  }
  async stopScreen(): Promise<void> {
    const t = this.screenTrack;
    if (!t) return;
    this.screenTrack = null;
    t.onended = null;
    t.stop();
    const camOn = this.cameraBefore && Boolean(this.videoTrack);
    this.localMedia = this.videoTrack ? new MediaStream([this.videoTrack]) : null;
    for (const l of this.links.values()) { if (l.sendersVideo) await l.sendersVideo.replaceTrack(camOn ? this.videoTrack : null).catch(() => undefined); }
    this.me = { ...this.me, camera: camOn, screen: false };
    this.people.set(this.me.id, this.me);
    this.wire({ t: 'state', from: this.me.id, d: this.me });
    this.applyQuality();
    this.emit();
  }

  setDataSaver(on: boolean): void { this.saver = on; this.applyQuality(); this.emit(); }

  // ---------- board over the private links ----------
  sendBoard(m: BoardMessage, to?: string): void {
    const text = JSON.stringify({ ...m, f: this.me.id });
    this.links.forEach((l, id) => { if ((!to || to === id) && l.channel.readyState === 'open') l.channel.send(text); });
  }
  setStudentsMayDraw(on: boolean): void {
    if (!privileged(this.me.role)) return;
    this.studentsMayDraw = on;
    this.sendBoard({ k: 'perm', students: on });
    this.emit();
  }
  setBoardOpen(open: boolean): void {
    if (!privileged(this.me.role)) return;
    this.boardOpen = open;
    this.sendBoard({ k: 'open', open });
    this.emit();
  }

  // ---------- inside ----------
  private readonly bye = (): void => { this.wire({ t: 'bye', from: this.me.id }); };
  // Switching apps only pauses the page. Only a page that is really closing tells the others goodbye.
  private readonly onHide = (e: PageTransitionEvent): void => { if (!e.persisted) this.bye(); };
  // Coming back to the class: any link that went quiet while the phone was away is rebuilt at once.
  private readonly onShow = (): void => {
    if (document.visibilityState !== 'visible' || this.stopped) return;
    this.links.forEach((l, id) => { if (l.pc.connectionState !== 'connected') this.nudge(id); });
  };
  /** Rebuilds the private link to one person, keeping them in the class. */
  private nudge(id: string): void {
    if (this.stopped || !this.people.has(id)) return;
    this.dropLink(id);
    this.wire({ t: 'hello', from: this.me.id, to: id, d: this.me });
  }
  private emit(): void { this.listeners.forEach((fn) => fn()); }
  private wire(m: Wire): void { if (this.channel) void this.channel.send({ type: 'broadcast', event: 'w', payload: m }).catch(() => undefined); }

  private videoCount(): number { return [...this.people.values()].filter((p) => p.camera).length; }

  private settle(): void {
    if (this.stopped) return;
    if (this.me.role === 'student' && this.me.camera && this.videoCount() > MAX_VIDEO) {
      void this.setCamera(false);
      this.notice = `The class is full of cameras (${MAX_VIDEO} at most). Your camera was turned off to keep the class smooth. You still hear and see the others.`;
      this.opts.onNotice?.(this.notice);
      this.emit();
    }
  }

  private async onWire(m: Wire): Promise<void> {
    if (this.stopped || m.from === this.me.id || (m.to && m.to !== this.me.id)) return;
    this.seen.set(m.from, Date.now());
    switch (m.t) {
      case 'hello': {
        const p = m.d as Person;
        if (!p || typeof p.id !== 'string') return;
        this.people.set(p.id, { id: p.id, name: String(p.name).slice(0, 60), role: p.role === 'admin' || p.role === 'teacher' ? p.role : 'student', camera: Boolean(p.camera), mic: Boolean(p.mic), soundOnly: Boolean(p.soundOnly) });
        if (!m.reply) {
          this.dropLink(p.id);
          this.wire({ t: 'hello', from: this.me.id, to: p.id, reply: true, d: this.me });
          this.makeLink(p.id, true);
        }
        this.applyQuality();
        this.emit();
        break;
      }
      case 'state': {
        const p = m.d as Person;
        const old = this.people.get(m.from);
        if (old && p) this.people.set(m.from, { ...old, camera: Boolean(p.camera), mic: Boolean(p.mic) });
        this.applyQuality();
        this.emit();
        break;
      }
      case 'bye': this.dropPerson(m.from); break;
      case 'offer': case 'answer': case 'ice': await this.onSignal(m); break;
      default: break;
    }
  }

  private makeLink(id: string, offerer: boolean): Link {
    // After a link has failed once, the next try goes only through the relay, because the direct route is blocked.
    const pc = new RTCPeerConnection({ iceServers: this.ice, ...(this.relay && (this.fails.get(id) ?? 0) >= 1 ? { iceTransportPolicy: 'relay' as RTCIceTransportPolicy } : {}) });
    const stream = new MediaStream();
    const channel = pc.createDataChannel('board', { negotiated: true, id: 1 });
    const link: Link = { id, pc, polite: this.me.id > id, making: false, stream, channel, sendersVideo: null, lostAt: 0, born: Date.now(), bytes: 0, flowAt: Date.now() };
    this.links.set(id, link);
    pc.ontrack = (e) => {
      if (!stream.getTracks().includes(e.track)) stream.addTrack(e.track);
      this.emit();
    };
    pc.onicecandidate = (e) => { if (e.candidate) this.wire({ t: 'ice', from: this.me.id, to: id, d: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      link.lostAt = pc.connectionState === 'disconnected' || pc.connectionState === 'failed' ? Date.now() : 0;
      if (pc.connectionState === 'failed') { try { pc.restartIce(); } catch { /* the sweep removes it */ } }
      this.emit();
    };
    channel.onopen = () => {
      if (privileged(this.me.role)) { this.sendBoard({ k: 'perm', students: this.studentsMayDraw }, id); this.sendBoard({ k: 'open', open: this.boardOpen }, id); }
      this.sendBoard({ k: 'need' }, id);
    };
    channel.onmessage = (e) => this.onChannel(id, String(e.data));
    pc.onnegotiationneeded = async () => {
      if (!offerer) return;
      try {
        link.making = true;
        await pc.setLocalDescription();
        this.wire({ t: 'offer', from: this.me.id, to: id, d: pc.localDescription?.toJSON() });
      } catch (e) { console.warn('[authaly:room_offer]', e); } finally { link.making = false; }
    };
    // One sound link and one picture link, always. Turning a camera on or off needs no new negotiation.
    pc.addTransceiver('audio', { direction: 'sendrecv', streams: [stream] }).sender.replaceTrack(this.audioTrack).catch(() => undefined);
    const v = pc.addTransceiver('video', { direction: this.me.soundOnly ? 'inactive' : 'sendrecv', streams: [stream] });
    link.sendersVideo = v.sender;
    if (this.me.camera || this.screenTrack) void v.sender.replaceTrack(this.outgoing()).catch(() => undefined);
    this.applyQuality();
    return link;
  }

  private async onSignal(m: Wire): Promise<void> {
    let link = this.links.get(m.from);
    if (m.t === 'offer') {
      if (!link) link = this.makeLink(m.from, false);
      const desc = m.d as RTCSessionDescriptionInit;
      const collision = link.making || link.pc.signalingState !== 'stable';
      if (collision && !link.polite) return;
      try {
        await link.pc.setRemoteDescription(desc);
        for (const t of link.pc.getTransceivers()) {
          if (t.receiver.track.kind === 'video') { t.direction = this.me.soundOnly ? 'inactive' : 'sendrecv'; link.sendersVideo = t.sender; await t.sender.replaceTrack(this.outgoing()).catch(() => undefined); }
          else { t.direction = 'sendrecv'; await t.sender.replaceTrack(this.audioTrack).catch(() => undefined); }
        }
        await link.pc.setLocalDescription();
        this.wire({ t: 'answer', from: this.me.id, to: m.from, d: link.pc.localDescription?.toJSON() });
        this.applyQuality();
      } catch (e) { console.warn('[authaly:room_answer]', e); }
    } else if (link) {
      try {
        if (m.t === 'answer') { if (link.pc.signalingState === 'have-local-offer') await link.pc.setRemoteDescription(m.d as RTCSessionDescriptionInit); }
        else await link.pc.addIceCandidate(m.d as RTCIceCandidateInit);
      } catch { /* a late candidate from an old attempt is harmless */ }
    }
  }

  private onChannel(from: string, text: string): void {
    let m: BoardMessage;
    try { m = JSON.parse(text) as BoardMessage; } catch { return; }
    const person = this.people.get(from);
    if (!person || typeof m.k !== 'string') return;
    // Who sent it is known from the private link, not from what the message says.
    if (m.k === 'perm' && privileged(person.role)) { this.studentsMayDraw = Boolean(m.students); this.emit(); return; }
    if (m.k === 'open' && privileged(person.role)) {
      const was = this.boardOpen; this.boardOpen = Boolean(m.open); this.emit();
      if (this.boardOpen && !was) this.boardOpenListeners.forEach((fn) => fn());
      return;
    }
    this.boardListeners.forEach((fn) => fn(person, m));
  }

  private dropLink(id: string): void {
    const l = this.links.get(id);
    if (!l) return;
    l.channel.close(); l.pc.close(); this.links.delete(id);
  }
  private dropPerson(id: string): void { this.dropLink(id); this.people.delete(id); this.emit(); }
  private sweep(): void {
    const now = Date.now();
    // A link that went quiet is rebuilt, not abandoned. The one with the larger id starts, so both sides do not start together.
    this.links.forEach((l, id) => {
      if (l.pc.connectionState === 'connected') this.seen.set(id, now);
      this.watch(l, id, now);
      if (l.lostAt && now - l.lostAt > (this.me.id > id ? 8000 : 25000)) this.nudge(id);
    });
    // A person is removed only after a real goodbye, or after two minutes with no sign of life at all.
    this.people.forEach((_p, id) => {
      if (id === this.me.id) return;
      const last = this.seen.get(id) ?? this.startedAt;
      if (now - last > 120000) this.dropPerson(id);
    });
    this.checkStuck();
  }

  // A link must really carry sound or picture. "Connected" alone is not enough: on some networks the handshake finishes
  // but nothing flows. A link that never opens, or opens and stays silent, is rebuilt, and the next try uses the relay only.
  private watch(l: Link, id: string, now: number): void {
    const state = l.pc.connectionState;
    if (state !== 'connected') {
      if (state !== 'disconnected' && state !== 'failed' && now - l.born > 14000) { this.fails.set(id, (this.fails.get(id) ?? 0) + 1); this.nudge(id); }
      return;
    }
    const who = this.people.get(id);
    if (!who || !(who.mic || who.camera)) { l.flowAt = now; return; }
    void l.pc.getStats().then((stats) => {
      let bytes = 0;
      stats.forEach((r) => { if (r.type === 'inbound-rtp' && typeof r.bytesReceived === 'number') bytes += r.bytesReceived; });
      if (bytes > l.bytes) { l.bytes = bytes; l.flowAt = Date.now(); this.fails.set(id, 0); return; }
      if (Date.now() - l.flowAt > 12000 && this.links.get(id) === l) { this.fails.set(id, (this.fails.get(id) ?? 0) + 1); this.nudge(id); }
    }).catch(() => undefined);
  }

  // Other people are here but no link has opened: say so plainly and offer another try.
  private checkStuck(): void {
    const trouble = this.people.size > 1 && this.connectedCount() === 0 && Date.now() - this.startedAt > 15000;
    if (trouble && !this.stuck) {
      this.stuck = true;
      this.linkNotice = this.relay
        ? 'The class link is slow to open. Tap Try again.'
        : 'Your network is blocking the direct class link. Tap Try again, or switch between Wi-Fi and mobile data.';
      this.notice = this.linkNotice;
      this.opts.onNotice?.(this.notice);
      this.emit();
    } else if (this.stuck && !trouble && this.connectedCount() > 0) {
      this.stuck = false;
      if (this.notice === this.linkNotice) this.notice = '';
      this.emit();
    }
  }

  /** Starts the handshake again with everyone, without leaving the class. */
  async reconnect(): Promise<void> {
    if (this.stopped) return;
    [...this.links.keys()].forEach((id) => this.dropLink(id));
    this.stuck = false;
    if (this.notice === this.linkNotice) this.notice = '';
    this.startedAt = Date.now();
    this.emit();
    const ice = await loadIceServers();
    this.ice = ice.servers;
    this.relay = ice.relay;
    if (this.stopped) return;
    this.wire({ t: 'hello', from: this.me.id, d: this.me });
  }

  // Picture size follows how many cameras are on and how good the network is, so the class stays smooth and cheap.
  private applyQuality(): void {
    const n = Math.max(1, this.videoCount());
    const slow = this.saver || networkLevel() === 'slow';
    const tier = slow ? { bits: 60_000, fps: 10, scale: 2 } : n <= 2 ? { bits: 500_000, fps: 24, scale: 1 } : n <= 4 ? { bits: 250_000, fps: 15, scale: 1.5 } : { bits: 120_000, fps: 12, scale: 2 };
    this.links.forEach((l) => {
      for (const s of l.pc.getSenders()) {
        const params = s.getParameters();
        if (!params.encodings || params.encodings.length === 0) continue;
        if (s.track?.kind === 'video' || s === l.sendersVideo) {
          params.encodings[0].maxBitrate = tier.bits;
          params.encodings[0].maxFramerate = tier.fps;
          params.encodings[0].scaleResolutionDownBy = tier.scale;
        } else if (s.track?.kind === 'audio') {
          // Speech needs about 24 kbit/s to sound clear; a weak network keeps 20. Voice is also sent first when the line is crowded.
          params.encodings[0].maxBitrate = slow ? 20_000 : 32_000;
          params.encodings[0].priority = 'high';
          params.encodings[0].networkPriority = 'high';
          if (s.track && 'contentHint' in s.track) (s.track as MediaStreamTrack & { contentHint: string }).contentHint = 'speech';
        }
        void s.setParameters(params).catch(() => undefined);
      }
    });
  }

  private async measure(): Promise<void> {
    let total = 0;
    for (const [id, l] of this.links) {
      try {
        const stats = await l.pc.getStats();
        let sum = 0;
        stats.forEach((r) => { if (r.type === 'transport') sum += (Number(r.bytesSent) || 0) + (Number(r.bytesReceived) || 0); });
        this.lastBytes.set(id, Math.max(sum, this.lastBytes.get(id) ?? 0));
      } catch { /* a closed link has no numbers */ }
    }
    this.lastBytes.forEach((b) => { total += b; });
    if (total !== this.bytes) { this.bytes = total; this.emit(); }
  }
}

/** Who is signed in, for the name shown on the video tile. */
export async function currentPerson(): Promise<{ id: string; name: string }> {
  const { client } = getSupabaseClient();
  const { data } = (await client?.auth.getUser()) ?? { data: { user: null } };
  const u = data.user;
  if (!u) throw new Error('Sign in first.');
  const meta = (u.user_metadata ?? {}) as { full_name?: string; name?: string };
  return { id: u.id, name: (meta.full_name ?? meta.name ?? u.email?.split('@')[0] ?? 'Guest').slice(0, 60) };
}
