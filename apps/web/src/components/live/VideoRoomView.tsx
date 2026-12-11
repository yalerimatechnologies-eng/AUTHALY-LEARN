import React, { useEffect, useRef, useState } from 'react';
import { Gauge, Mic, MicOff, ScreenShare, PenLine, PhoneOff, Pin, Users, Video, VideoOff, WifiOff } from 'lucide-react';
import { privileged, VideoRoom, type Tile } from '../../services/videoRoom';
import { peerStatus } from '../../services/peerChat';
import { Board } from './Board';
import { noticeDialog } from '../../services/dialog';

const mb = (n: number) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

const TileView: React.FC<{ tile: Tile; pinned: boolean; small: boolean; onPin: () => void }> = ({ tile, pinned, small, onPin }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  const { person, self, stream } = tile;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => undefined);
  }, [stream, person.camera]);
  const connecting = !self && tile.link !== 'connected';
  return (
    <button type="button" aria-label={`${person.name}${self ? ' (you)' : ''}. Tap to ${pinned ? 'unpin' : 'enlarge'}`} onClick={onPin}
      className={`relative overflow-hidden rounded-2xl bg-slate-900 text-left ${small ? 'h-24 w-32 shrink-0' : 'aspect-[4/3] w-full'} ${pinned ? 'ring-2 ring-[#00C8FF]' : ''}`}>
      <video ref={ref} autoPlay playsInline muted={self} className={`h-full w-full ${person.screen ? 'object-contain' : 'object-cover'} ${self && !person.screen ? '-scale-x-100' : ''} ${person.camera ? '' : 'invisible'}`}><track kind="captions" /></video>
      {!person.camera && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0055FF] text-xl font-extrabold text-white">{person.name.trim().charAt(0).toUpperCase() || '?'}</span>
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1 pt-4 text-[11px] font-bold text-white">
        {person.mic ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3 text-red-300" />}
        <span className="truncate">{person.name}{self ? ' (you)' : ''}</span>
        {privileged(person.role) && <span className="rounded bg-[#0055FF] px-1 text-[9px]">{person.role === 'admin' ? 'ADMIN' : 'TEACHER'}</span>}
      </span>
      {connecting && <span className="absolute right-1 top-1 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white"><WifiOff className="h-3 w-3" /> {tile.link === 'disconnected' || tile.link === 'failed' ? 'reconnecting' : 'connecting'}</span>}
      {pinned && <Pin className="absolute left-1 top-1 h-4 w-4 text-white" />}
    </button>
  );
};

// The live class screen: everybody's picture, the controls, and the board.
export const VideoRoomView: React.FC<{ room: VideoRoom; onLeave: () => void; leaveLabel?: string; cameraSource?: () => Promise<MediaStreamTrack | null> }> = ({ room, onLeave, leaveLabel = 'Leave', cameraSource }) => {
  const [, tick] = useState(0);
  const [boardOn, setBoardOn] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [studentsMayShare, setStudentsMayShare] = useState(false);
  useEffect(() => room.onChange(() => tick((n) => n + 1)), [room]);
  useEffect(() => { if (!privileged(room.self.role)) void peerStatus().then((r) => setStudentsMayShare(r.data.screenShare)); }, [room]);
  useEffect(() => room.onBoardOpen(() => setBoardOn(true)), [room]);

  const tiles = room.tiles();
  const me = room.self;
  const showBoard = boardOn || room.boardOpen;
  const pinned = tiles.find((t) => t.person.id === pin) ?? null;
  const rest = pinned ? tiles.filter((t) => t !== pinned) : tiles;
  const cols = rest.length <= 1 ? 1 : rest.length <= 4 ? 2 : 3;
  const strip = showBoard || Boolean(pinned);

  const toggleCamera = async () => {
    if (me.camera) { await room.setCamera(false); return; }
    let track: MediaStreamTrack | null = null;
    if (!room.hasCameraTrack() && cameraSource) track = await cameraSource();
    if (!room.hasCameraTrack() && !track) { void noticeDialog({ title: 'Camera is off', message: 'Allow the camera for this app in your phone or browser settings, then tap Camera again.', tone: 'warning' }); return; }
    await room.setCamera(true, track);
  };
  const canShare = VideoRoom.canShareScreen() && (privileged(me.role) || studentsMayShare);
  const toggleShare = async () => {
    try { if (room.sharing) await room.stopScreen(); else await room.startScreen(); } catch (e) {
      const text = e instanceof Error ? e.message : '';
      if (!/denied|abort|cancel|NotAllowed/i.test(text)) void noticeDialog({ title: 'Screen sharing', message: text || 'Could not share the screen.', tone: 'warning' });
    }
  };
  const btn = (on: boolean, warn = false) => `flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-[11px] font-bold ${warn ? 'bg-red-600 text-white' : on ? 'bg-[#0055FF] text-white' : 'bg-white text-slate-800'}`;

  return (
    <div className="space-y-3" data-testid="room">
      <div className="flex items-center justify-between gap-2 text-xs font-bold">
        <span className="flex items-center gap-2 rounded-full bg-red-600 px-3 py-1 text-white"><span className="h-2 w-2 animate-pulse rounded-full bg-white" /> LIVE VIDEO</span>
        <span className="flex items-center gap-1"><Users className="h-4 w-4" /> {tiles.length}</span>
        <span title="Data used by this phone in this class" className="rounded-full bg-slate-100 px-2 py-1 text-slate-700">{mb(room.usedBytes)} MB used</span>
      </div>
      {room.notice && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
          <span className="min-w-0 flex-1">{room.notice}</span>
          {room.stuck && <button type="button" onClick={() => void room.reconnect()} className="min-h-[36px] rounded-lg bg-amber-500 px-3 font-bold text-white">Try again</button>}
        </p>
      )}

      {showBoard && <Board room={room} />}

      {pinned && <div className="w-full"><TileView tile={pinned} pinned small={false} onPin={() => setPin(null)} /></div>}
      <div className={strip ? 'flex gap-2 overflow-x-auto pb-1' : 'grid gap-2'} style={strip ? undefined : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {rest.map((t) => <TileView key={t.person.id} tile={t} pinned={false} small={strip} onPin={() => setPin(t.person.id)} />)}
      </div>

      <div className={`grid gap-2 ${canShare ? 'grid-cols-6' : 'grid-cols-5'}`}>
        <button type="button" aria-pressed={me.mic} aria-label={me.mic ? 'Mute microphone' : 'Unmute microphone'} onClick={() => room.setMic(!me.mic)} className={btn(me.mic)}>
          {me.mic ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}{me.mic ? 'Mic on' : 'Muted'}
        </button>
        <button type="button" aria-pressed={me.camera} aria-label={me.camera ? 'Turn camera off' : 'Turn camera on'} onClick={() => void toggleCamera()} className={btn(me.camera)}>
          {me.camera ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}Camera
        </button>
        {canShare && (
          <button type="button" aria-pressed={room.sharing} aria-label={room.sharing ? 'Stop sharing screen' : 'Share screen'} onClick={() => void toggleShare()} className={btn(room.sharing)}>
            <ScreenShare className="h-5 w-5" />{room.sharing ? 'Sharing' : 'Share'}
          </button>
        )}
        <button type="button" aria-pressed={showBoard} aria-label="Board" onClick={() => { const next = !showBoard; setBoardOn(next); if (privileged(me.role)) room.setBoardOpen(next); }} className={btn(showBoard)}>
          <PenLine className="h-5 w-5" />Board
        </button>
        <button type="button" aria-pressed={room.dataSaver} aria-label="Data saver" onClick={() => room.setDataSaver(!room.dataSaver)} className={btn(room.dataSaver)}>
          <Gauge className="h-5 w-5" />{room.dataSaver ? 'Saver on' : 'Data saver'}
        </button>
        <button type="button" aria-label={leaveLabel} onClick={onLeave} className={btn(false, true)}>
          <PhoneOff className="h-5 w-5" />{leaveLabel}
        </button>
      </div>
    </div>
  );
};
export default VideoRoomView;
