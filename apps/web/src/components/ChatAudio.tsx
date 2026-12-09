import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { resolveVoice } from '../services/voiceStorage';

const BARS = 30;
let playing: HTMLAudioElement | null = null; // only one voice message plays at a time
const SPEEDS = [1, 1.25, 1.5, 2, 3, 4, 5];
let chosenSpeed = (() => { try { const n = Number(localStorage.getItem('authaly.voice.speed')); return SPEEDS.includes(n) ? n : 1; } catch { return 1; } })();

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// A repeatable wave shape per message. It is a design, not the real sound, so no audio is downloaded to draw it.
function shape(seed: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: BARS }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    const v = ((h >>> 0) % 1000) / 1000;
    return 0.22 + 0.78 * Math.abs(Math.sin(i * 0.5 + v * 3)) * (0.55 + 0.45 * v);
  });
}

// Plays signed links, local previews and older stored recordings. Loads only when played.
export const ChatAudio: React.FC<{ url?: string; seconds?: number; seed?: string; mine?: boolean }> = ({ url, seconds, seed, mine }) => {
  const audio = useRef<HTMLAudioElement | null>(null);
  const frame = useRef(0);
  const wanted = useRef<number | null>(null);
  const [source, setSource] = useState(url?.startsWith('storage:') ? '' : url ?? '');
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(seconds ?? 0);
  const [problem, setProblem] = useState('');
  const [speed, setSpeed] = useState(chosenSpeed);
  const bars = React.useMemo(() => shape(seed ?? `${seconds ?? 0}`), [seed, seconds]);

  useEffect(() => {
    if (url && !url.startsWith('storage:')) setSource(url);
  }, [url]);

  const tick = useCallback(() => {
    const el = audio.current;
    if (el) {
      setAt(el.currentTime);
      if (Number.isFinite(el.duration) && el.duration > 0) setLength(el.duration);
    }
    frame.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    if (playing === audio.current) playing = null;
  }, []);

  const toggle = async () => {
    setProblem('');
    let src = source;
    if (!src && url?.startsWith('storage:')) {
      setBusy(true);
      try {
        src = await resolveVoice(url);
        setSource(src);
      } catch (e) {
        setProblem(e instanceof Error ? e.message : 'Could not load.');
        return;
      } finally {
        setBusy(false);
      }
    }
    const el = audio.current;
    if (!el || !src) return;
    if (!el.paused) return el.pause();
    if (playing && playing !== el) playing.pause();
    playing = el;
    if (el.src !== src && !el.src.endsWith(src)) el.src = src;
    if (wanted.current !== null) {
      el.currentTime = wanted.current;
      wanted.current = null;
    }
    el.playbackRate = chosenSpeed;
    el.play().catch(() => setProblem('Could not play this message.'));
  };

  // Tap or drag along the wave to jump to a place; the arrow keys move 5 seconds.
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.type === 'pointermove' && e.buttons !== 1) return;
    const box = e.currentTarget.getBoundingClientRect();
    const target = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (length || 0);
    const el = audio.current;
    if (el && el.src) el.currentTime = target;
    else wanted.current = target;
    setAt(target);
  };

  const faster = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    chosenSpeed = next;
    try { localStorage.setItem('authaly.voice.speed', String(next)); } catch { /* optional */ }
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  if (!url) return <span className="text-xs opacity-80">Preparing voice message…</span>;
  const progress = length > 0 ? Math.min(1, at / length) : 0;
  const idle = mine ? 'bg-white/40' : 'bg-slate-300';
  const done = mine ? 'bg-white' : 'bg-[#0055FF]';

  return (
    <div className="lg-voice flex w-56 max-w-full items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={on ? 'Pause voice message' : 'Play voice message'}
        onClick={() => void toggle()}
        className={`lg-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${mine ? 'bg-white text-[#0055FF]' : 'bg-[#0055FF] text-white'}`}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : on ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div role="slider" aria-label="Voice message position" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(at)} tabIndex={0} onPointerDown={seek} onPointerMove={seek} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const el = audio.current; const to = Math.max(0, Math.min(length || 0, (el?.currentTime ?? at) + (e.key === 'ArrowRight' ? 5 : -5))); if (el && el.src) el.currentTime = to; setAt(to); } }} className="flex h-7 cursor-pointer touch-none items-center gap-[2px]">
          {bars.map((h, i) => (
            <span key={i} className={`w-[3px] rounded-full transition-colors ${i / BARS < progress ? done : idle} ${on && Math.abs(i / BARS - progress) < 0.06 ? 'authaly-wave' : ''}`} style={{ height: `${Math.round(h * 100)}%` }} />
          ))}
        </div>
        <p className="text-[11px] tabular-nums opacity-80" aria-live="off">{on || at > 0 ? `${clock(at)} / ${clock(length)}` : clock(length)}</p>
        {problem && <p role="alert" className="text-[11px] text-red-500">{problem}</p>}
      </div>
      <button type="button" aria-label={`Playback speed ${speed} times. Tap to change`} onClick={faster} className={`h-7 min-w-[34px] shrink-0 rounded-full px-1 text-[11px] font-extrabold tabular-nums ${mine ? 'bg-white/25 text-white' : 'bg-slate-100 text-[#0055FF]'}`}>{speed}x</button>
      <audio
        ref={audio}
        preload="none"
        onPlay={() => { setOn(true); cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(tick); }}
        onPause={() => { setOn(false); cancelAnimationFrame(frame.current); }}
        onEnded={() => { setOn(false); setAt(0); cancelAnimationFrame(frame.current); }}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration); }}
        onError={() => { if (audio.current?.src) setProblem('This voice message could not be played.'); }}
      >
        <track kind="captions" />
      </audio>
    </div>
  );
};
