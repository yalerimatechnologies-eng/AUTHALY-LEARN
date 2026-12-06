import { isQuiet } from './quiet';

// The Authaly class ring: a bright rising bell tune, made from sound waves on the phone (no file to download).
const TUNE: Array<[number, number]> = [[784, 0], [988, 0.18], [1175, 0.36], [1568, 0.54], [1175, 0.9], [1568, 1.08]]; // note Hz, start seconds
const LOOP = 2.4;

let ctx: AudioContext | null = null;
let timer = 0;

function bell(c: AudioContext, freq: number, at: number): void {
  [[1, 0.5], [2, 0.18], [3.01, 0.08]].forEach(([mult, level]) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level * 0.5, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.75);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + 0.8);
  });
}

function playOnce(): void {
  if (isQuiet() || !ctx) return;
  void ctx.resume().catch(() => undefined);
  const now = ctx.currentTime + 0.05;
  TUNE.forEach(([freq, offset]) => bell(ctx as AudioContext, freq, now + offset));
  try { navigator.vibrate?.([300, 150, 300, 150, 600]); } catch { /* optional */ }
}

export function startRing(): void {
  if (timer) return;
  try { ctx = new AudioContext(); } catch { ctx = null; }
  playOnce();
  timer = window.setInterval(playOnce, LOOP * 1000);
}

export function stopRing(): void {
  window.clearInterval(timer);
  timer = 0;
  try { navigator.vibrate?.(0); } catch { /* optional */ }
  const old = ctx;
  ctx = null;
  if (old) window.setTimeout(() => void old.close().catch(() => undefined), 900);
}
