import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Crosshair, Download, Eraser, Minus, Pencil, Shapes, Square, Trash2, Type, Undo2 } from 'lucide-react';
import { privileged, type BoardMessage, type Person, type VideoRoom } from '../../services/videoRoom';
import { confirmDialog } from '../../services/dialog';

type Tool = 'pen' | 'eraser' | 'shape' | 'text' | 'laser';
type Shape = 'line' | 'rect' | 'ellipse';
interface El { id: string; by: string; tool: 'pen' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'text'; color: string; size: number; pts?: number[]; a?: [number, number]; b?: [number, number]; text?: string }

const COLORS = ['#111827', '#dc2626', '#0055ff', '#16a34a', '#f59e0b', '#7c3aed'];
const SIZES = [2, 5, 10];
const RATIO = 0.62;
const rid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, list: El[]): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const e of list) {
    const lw = Math.max(1, (e.size * w) / 800) * (e.tool === 'eraser' ? 4 : 1);
    ctx.strokeStyle = e.tool === 'eraser' ? '#ffffff' : e.color;
    ctx.fillStyle = e.color;
    ctx.lineWidth = lw;
    if ((e.tool === 'pen' || e.tool === 'eraser') && e.pts && e.pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(e.pts[0] * w, e.pts[1] * h);
      if (e.pts.length === 2) ctx.lineTo(e.pts[0] * w + 0.1, e.pts[1] * h);
      for (let i = 2; i < e.pts.length; i += 2) ctx.lineTo(e.pts[i] * w, e.pts[i + 1] * h);
      ctx.stroke();
    } else if (e.a && e.b && e.tool === 'line') {
      ctx.beginPath(); ctx.moveTo(e.a[0] * w, e.a[1] * h); ctx.lineTo(e.b[0] * w, e.b[1] * h); ctx.stroke();
    } else if (e.a && e.b && e.tool === 'rect') {
      ctx.strokeRect(e.a[0] * w, e.a[1] * h, (e.b[0] - e.a[0]) * w, (e.b[1] - e.a[1]) * h);
    } else if (e.a && e.b && e.tool === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(((e.a[0] + e.b[0]) / 2) * w, ((e.a[1] + e.b[1]) / 2) * h, Math.abs(e.b[0] - e.a[0]) * w / 2, Math.abs(e.b[1] - e.a[1]) * h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (e.a && e.tool === 'text' && e.text) {
      ctx.font = `${Math.max(12, e.size * 3.2 * (w / 800))}px sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(e.text, e.a[0] * w, e.a[1] * h);
    }
  }
}

// A shared board. Five tools: pen, eraser, shapes, text and a laser pointer.
export const Board: React.FC<{ room: VideoRoom }> = ({ room }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const els = useRef<El[]>([]);
  const lasers = useRef<Map<string, { x: number; y: number; at: number }>>(new Map());
  const live = useRef<{ el: El; sent: number; timer: number } | null>(null);
  const drag = useRef<{ a: [number, number]; b: [number, number] } | null>(null);
  const lastLaser = useRef(0);
  const frame = useRef(0);
  const [tool, setTool] = useState<Tool>('pen');
  const [shape, setShape] = useState<Shape>('line');
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [typing, setTyping] = useState<{ x: number; y: number } | null>(null);
  const [word, setWord] = useState('');
  const [, bump] = useState(0);
  const me = room.self;
  const may = room.mayDraw(me);

  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvas.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      const list = [...els.current];
      if (drag.current) {
        const t = tool === 'shape' ? shape : 'line';
        list.push({ id: 'p', by: me.id, tool: t, color, size, a: drag.current.a, b: drag.current.b });
      }
      paint(ctx, c.width, c.height, list);
      const now = Date.now();
      lasers.current.forEach((d, k) => {
        if (now - d.at > 1200) { lasers.current.delete(k); return; }
        ctx.globalAlpha = 1 - (now - d.at) / 1200;
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(d.x * c.width, d.y * c.height, Math.max(6, c.width / 70), 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      });
      if (lasers.current.size) draw();
    });
  }, [color, me.id, shape, size, tool]);

  useEffect(() => {
    const fit = () => {
      const c = canvas.current; const b = box.current;
      if (!c || !b) return;
      const w = Math.max(240, Math.floor(b.clientWidth));
      c.width = w; c.height = Math.floor(w * RATIO);
      draw();
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (ro && box.current) ro.observe(box.current);
    return () => ro?.disconnect();
  }, [draw]);

  useEffect(() => {
    const upsert = (el: El) => {
      const i = els.current.findIndex((x) => x.id === el.id);
      if (i >= 0) els.current[i] = el; else els.current.push(el);
    };
    const off = room.onBoard((from: Person, m: BoardMessage) => {
      const allowed = room.mayDraw(from);
      if (m.k === 'need') {
        if (privileged(room.self.role)) els.current.forEach((el) => room.sendBoard({ k: 'el', el }, from.id));
        return;
      }
      if (m.k === 'clear') { if (privileged(from.role)) { els.current = []; draw(); } return; }
      if (!allowed) return;
      if (m.k === 'laser') { lasers.current.set(from.id, { x: Number(m.x) || 0, y: Number(m.y) || 0, at: Date.now() }); draw(); return; }
      if (m.k === 'pts' && typeof m.id === 'string' && Array.isArray(m.p)) {
        const found = els.current.find((x) => x.id === m.id);
        const add = (m.p as unknown[]).map(Number).filter((n) => Number.isFinite(n));
        if (found && found.by === from.id) found.pts = [...(found.pts ?? []), ...add].slice(-20000);
        else if (!found) els.current.push({ id: String(m.id).slice(0, 40), by: from.id, tool: m.tool === 'eraser' ? 'eraser' : 'pen', color: String(m.color ?? '#111827').slice(0, 9), size: Number(m.size) || 4, pts: add });
        draw(); return;
      }
      if (m.k === 'el' && m.el && typeof m.el === 'object') {
        const el = m.el as El;
        if (typeof el.id !== 'string' || el.id.length > 40) return;
        const byOwner = privileged(from.role) ? el.by : from.id;
        upsert({ ...el, by: typeof byOwner === 'string' ? byOwner : from.id, text: el.text ? String(el.text).slice(0, 200) : undefined });
        draw(); return;
      }
      if (m.k === 'undo' && typeof m.id === 'string') {
        els.current = els.current.filter((x) => !(x.id === m.id && (x.by === from.id || privileged(from.role))));
        draw();
      }
    });
    const off2 = room.onChange(() => { bump((n) => n + 1); });
    room.sendBoard({ k: 'need' }); // a board that just opened asks the teacher for what is already drawn
    return () => { off(); off2(); };
  }, [room, draw]);

  const point = (e: React.PointerEvent): [number, number] => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const r4 = (n: number) => Math.round(n * 10000) / 10000;

  const flush = (force: boolean) => {
    const l = live.current;
    if (!l || !l.el.pts) return;
    if (l.el.pts.length > l.sent) {
      room.sendBoard({ k: 'pts', id: l.el.id, tool: l.el.tool, color: l.el.color, size: l.el.size, p: l.el.pts.slice(l.sent) });
      l.sent = l.el.pts.length;
    }
    if (force) window.clearInterval(l.timer);
  };

  const down = (e: React.PointerEvent) => {
    if (!may) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    if (tool === 'pen' || tool === 'eraser') {
      const el: El = { id: rid(), by: me.id, tool, color, size, pts: [r4(x), r4(y)] };
      els.current.push(el);
      const timer = window.setInterval(() => flush(false), 50);
      live.current = { el, sent: 0, timer };
      draw();
    } else if (tool === 'shape') { drag.current = { a: [x, y], b: [x, y] }; draw(); }
    else if (tool === 'text') { setTyping({ x, y }); setWord(''); }
    else if (tool === 'laser') { room.sendBoard({ k: 'laser', x: r4(x), y: r4(y) }); lasers.current.set(me.id, { x, y, at: Date.now() }); draw(); }
  };
  const move = (e: React.PointerEvent) => {
    if (!may) return;
    const [x, y] = point(e);
    if (live.current?.el.pts) { live.current.el.pts.push(r4(x), r4(y)); draw(); }
    else if (drag.current) { drag.current.b = [x, y]; draw(); }
    else if (tool === 'laser' && e.buttons > 0 && Date.now() - lastLaser.current > 40) {
      lastLaser.current = Date.now();
      room.sendBoard({ k: 'laser', x: r4(x), y: r4(y) });
      lasers.current.set(me.id, { x, y, at: Date.now() }); draw();
    }
  };
  const up = () => {
    if (live.current) { flush(true); room.sendBoard({ k: 'pts', id: live.current.el.id, tool: live.current.el.tool, color: live.current.el.color, size: live.current.el.size, p: [] }); live.current = null; }
    if (drag.current) {
      const d = drag.current; drag.current = null;
      if (Math.abs(d.a[0] - d.b[0]) + Math.abs(d.a[1] - d.b[1]) > 0.01) {
        const el: El = { id: rid(), by: me.id, tool: shape, color, size, a: [r4(d.a[0]), r4(d.a[1])], b: [r4(d.b[0]), r4(d.b[1])] };
        els.current.push(el); room.sendBoard({ k: 'el', el });
      }
      draw();
    }
  };

  const place = () => {
    if (!typing) return;
    const text = word.trim().slice(0, 200);
    if (text) {
      const el: El = { id: rid(), by: me.id, tool: 'text', color, size, a: [r4(typing.x), r4(typing.y)], text };
      els.current.push(el); room.sendBoard({ k: 'el', el });
    }
    setTyping(null); setWord(''); draw();
  };
  const undo = () => {
    for (let i = els.current.length - 1; i >= 0; i -= 1) {
      if (els.current[i].by === me.id) { const id = els.current[i].id; els.current.splice(i, 1); room.sendBoard({ k: 'undo', id }); break; }
    }
    draw();
  };
  const clear = () => { void confirmDialog({ title: 'Clear the board?', message: 'This clears the whole board for everyone in the class.', confirmLabel: 'Clear board', tone: 'danger' }).then((ok) => { if (!ok) return; els.current = []; room.sendBoard({ k: 'clear' }); draw(); }); };
  const save = () => { const c = canvas.current; if (!c) return; const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'authaly-board.png'; a.click(); };

  const tb = (on: boolean) => `flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl px-2 text-[10px] font-bold ${on ? 'bg-[#0055FF] text-white' : 'bg-slate-100 text-slate-700'} disabled:opacity-40`;
  return (
    <section aria-label="Board" className="space-y-2 rounded-2xl bg-white p-2 text-[#0A0D14]">
      <div ref={box} className="relative w-full overflow-hidden rounded-xl border border-slate-200">
        <canvas ref={canvas} data-testid="board" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="block w-full" style={{ touchAction: 'none', cursor: may ? (tool === 'text' ? 'text' : 'crosshair') : 'not-allowed' }} />
        {typing && (
          <input autoFocus aria-label="Board text" value={word} maxLength={200} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') place(); if (e.key === 'Escape') setTyping(null); }} onBlur={place}
            className="absolute rounded border border-[#0055FF] bg-white px-1 text-sm text-black" style={{ left: `${typing.x * 100}%`, top: `${typing.y * 100}%`, maxWidth: '60%' }} />
        )}
      </div>
      {!may && <p role="status" className="rounded-lg bg-slate-100 p-2 text-center text-xs font-semibold">Only your teacher can draw right now. You can watch.</p>}
      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Board tools">
        <button type="button" aria-label="Pen" aria-pressed={tool === 'pen'} disabled={!may} onClick={() => setTool('pen')} className={tb(tool === 'pen')}><Pencil className="h-4 w-4" />Pen</button>
        <button type="button" aria-label="Eraser" aria-pressed={tool === 'eraser'} disabled={!may} onClick={() => setTool('eraser')} className={tb(tool === 'eraser')}><Eraser className="h-4 w-4" />Eraser</button>
        <button type="button" aria-label="Shapes" aria-pressed={tool === 'shape'} disabled={!may} onClick={() => setTool('shape')} className={tb(tool === 'shape')}><Shapes className="h-4 w-4" />Shapes</button>
        <button type="button" aria-label="Text" aria-pressed={tool === 'text'} disabled={!may} onClick={() => setTool('text')} className={tb(tool === 'text')}><Type className="h-4 w-4" />Text</button>
        <button type="button" aria-label="Laser pointer" aria-pressed={tool === 'laser'} disabled={!may} onClick={() => setTool('laser')} className={tb(tool === 'laser')}><Crosshair className="h-4 w-4" />Laser</button>
      </div>
      {tool === 'shape' && may && (
        <div className="flex gap-1.5" role="group" aria-label="Shape">
          {([['line', Minus, 'Line'], ['rect', Square, 'Box'], ['ellipse', Circle, 'Circle']] as const).map(([k, Icon, label]) => (
            <button key={k} type="button" aria-label={`Shape ${label}`} aria-pressed={shape === k} onClick={() => setShape(k)} className={tb(shape === k)}><Icon className="h-4 w-4" />{label}</button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {COLORS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} disabled={!may} onClick={() => setColor(c)} className={`h-8 w-8 rounded-full border-2 ${color === c ? 'border-[#0055FF]' : 'border-white shadow'}`} style={{ background: c }} />)}
        <span className="mx-1 h-6 w-px bg-slate-300" />
        {SIZES.map((s) => <button key={s} type="button" aria-label={`Thickness ${s}`} aria-pressed={size === s} disabled={!may} onClick={() => setSize(s)} className={`flex h-9 w-9 items-center justify-center rounded-lg ${size === s ? 'bg-[#0055FF]/15' : 'bg-slate-100'}`}><span className="rounded-full bg-black" style={{ width: s + 4, height: s + 4 }} /></button>)}
        <span className="ml-auto flex gap-1.5">
          <button type="button" aria-label="Undo" disabled={!may} onClick={undo} className={tb(false)}><Undo2 className="h-4 w-4" />Undo</button>
          {privileged(me.role) && <button type="button" aria-label="Clear board" onClick={clear} className={tb(false)}><Trash2 className="h-4 w-4" />Clear</button>}
          <button type="button" aria-label="Save board picture" onClick={save} className={tb(false)}><Download className="h-4 w-4" />Save</button>
        </span>
      </div>
      {privileged(me.role) && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={room.studentsMayDraw} onChange={(e) => room.setStudentsMayDraw(e.target.checked)} /> Let students draw too
        </label>
      )}
    </section>
  );
};
export default Board;
