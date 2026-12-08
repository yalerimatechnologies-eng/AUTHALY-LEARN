import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlignJustify, ArrowUpRight, ChevronLeft, ChevronRight, Circle, Crosshair, Download, Eraser, Highlighter, LayoutGrid, Minus, Moon, Move, PaintBucket, Pencil, Plus, Shapes, Square, Trash2, Triangle, Type, Undo2 } from 'lucide-react';
import { privileged, type BoardMessage, type Person, type VideoRoom } from '../../services/videoRoom';
import { confirmDialog } from '../../services/dialog';

type Tool = 'pen' | 'highlight' | 'eraser' | 'shape' | 'text' | 'laser' | 'move';
type Shape = 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle';
type Bg = 'white' | 'lines' | 'grid' | 'dark';
type Kind = 'pen' | 'highlight' | 'eraser' | Shape | 'text';
interface El { id: string; by: string; pg: number; tool: Kind; color: string; size: number; fill?: boolean; pts?: number[]; a?: [number, number]; b?: [number, number]; text?: string }

const COLORS = ['#111827', '#ffffff', '#dc2626', '#0055ff', '#16a34a', '#f59e0b', '#7c3aed'];
const SIZES = [2, 5, 10];
const BGS: Bg[] = ['white', 'lines', 'grid', 'dark'];
const MAX_PAGES = 20;
const RATIO = 0.62;
const rid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const isShape = (t: Kind): t is Shape => t === 'line' || t === 'arrow' || t === 'rect' || t === 'ellipse' || t === 'triangle';
const cleanBg = (v: unknown): Bg => (BGS.includes(v as Bg) ? (v as Bg) : 'white');

function paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: Bg): void {
  ctx.fillStyle = bg === 'dark' ? '#16251d' : '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1;
  if (bg === 'lines') {
    ctx.strokeStyle = '#bfd3f2';
    const gap = h / 14;
    ctx.beginPath();
    for (let y = gap * 2; y < h; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.strokeStyle = '#f5a3a3';
    ctx.beginPath(); ctx.moveTo(w * 0.08, 0); ctx.lineTo(w * 0.08, h); ctx.stroke();
  } else if (bg === 'grid') {
    ctx.strokeStyle = '#d5deec';
    const gap = w / 32;
    ctx.beginPath();
    for (let x = gap; x < w; x += gap) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = gap; y < h; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
  }
}

function drawShape(ctx: CanvasRenderingContext2D, e: El, w: number, h: number): void {
  if (!e.a || !e.b) return;
  const [ax, ay, bx, by] = [e.a[0] * w, e.a[1] * h, e.b[0] * w, e.b[1] * h];
  ctx.beginPath();
  if (e.tool === 'line' || e.tool === 'arrow') {
    ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    if (e.tool === 'arrow') {
      const ang = Math.atan2(by - ay, bx - ax);
      const head = Math.max(10, ctx.lineWidth * 4);
      ctx.moveTo(bx, by); ctx.lineTo(bx - head * Math.cos(ang - 0.45), by - head * Math.sin(ang - 0.45));
      ctx.moveTo(bx, by); ctx.lineTo(bx - head * Math.cos(ang + 0.45), by - head * Math.sin(ang + 0.45));
    }
    ctx.stroke();
    return;
  }
  if (e.tool === 'rect') ctx.rect(ax, ay, bx - ax, by - ay);
  else if (e.tool === 'ellipse') ctx.ellipse((ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2, 0, 0, Math.PI * 2);
  else if (e.tool === 'triangle') { ctx.moveTo((ax + bx) / 2, ay); ctx.lineTo(bx, by); ctx.lineTo(ax, by); ctx.closePath(); }
  if (e.fill) { ctx.save(); ctx.globalAlpha = 0.3; ctx.fill(); ctx.restore(); }
  ctx.stroke();
}

// The drawing is made on its own transparent layer, so the eraser removes ink and never paints over the page.
function paintInk(ctx: CanvasRenderingContext2D, w: number, h: number, list: El[]): void {
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const e of list) {
    const base = Math.max(1, (e.size * w) / 800);
    ctx.globalCompositeOperation = e.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.globalAlpha = e.tool === 'highlight' ? 0.35 : 1;
    ctx.strokeStyle = e.tool === 'eraser' ? '#000000' : e.color;
    ctx.fillStyle = e.color;
    ctx.lineWidth = e.tool === 'eraser' ? base * 4 : e.tool === 'highlight' ? base * 4 : base;
    if ((e.tool === 'pen' || e.tool === 'eraser' || e.tool === 'highlight') && e.pts && e.pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(e.pts[0] * w, e.pts[1] * h);
      if (e.pts.length === 2) ctx.lineTo(e.pts[0] * w + 0.1, e.pts[1] * h);
      for (let i = 2; i < e.pts.length; i += 2) ctx.lineTo(e.pts[i] * w, e.pts[i + 1] * h);
      ctx.stroke();
    } else if (isShape(e.tool)) {
      drawShape(ctx, e, w, h);
    } else if (e.a && e.tool === 'text' && e.text) {
      ctx.font = `${Math.max(12, e.size * 3.2 * (w / 800))}px sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(e.text, e.a[0] * w, e.a[1] * h);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// Where a thing sits, in pixels. Used to pick it up and to show what is picked.
function bounds(e: El, w: number, h: number): [number, number, number, number] | null {
  if (e.pts && e.pts.length >= 2) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < e.pts.length; i += 2) { x0 = Math.min(x0, e.pts[i]); x1 = Math.max(x1, e.pts[i]); y0 = Math.min(y0, e.pts[i + 1]); y1 = Math.max(y1, e.pts[i + 1]); }
    return [x0 * w, y0 * h, x1 * w, y1 * h];
  }
  if (e.a && e.b) return [Math.min(e.a[0], e.b[0]) * w, Math.min(e.a[1], e.b[1]) * h, Math.max(e.a[0], e.b[0]) * w, Math.max(e.a[1], e.b[1]) * h];
  if (e.a && e.tool === 'text') {
    const fs = Math.max(12, e.size * 3.2 * (w / 800));
    return [e.a[0] * w, e.a[1] * h, e.a[0] * w + (e.text?.length ?? 1) * fs * 0.6, e.a[1] * h + fs * 1.2];
  }
  return null;
}
function segDist(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0; const dy = y1 - y0; const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
function hit(e: El, x: number, y: number, w: number, h: number): boolean {
  const tol = 12 + e.size;
  if (e.tool === 'eraser') return false;
  if ((e.tool === 'pen' || e.tool === 'highlight') && e.pts) {
    if (e.pts.length === 2) return Math.hypot(x - e.pts[0] * w, y - e.pts[1] * h) < tol;
    for (let i = 2; i < e.pts.length; i += 2) if (segDist(x, y, e.pts[i - 2] * w, e.pts[i - 1] * h, e.pts[i] * w, e.pts[i + 1] * h) < tol) return true;
    return false;
  }
  if ((e.tool === 'line' || e.tool === 'arrow') && e.a && e.b) return segDist(x, y, e.a[0] * w, e.a[1] * h, e.b[0] * w, e.b[1] * h) < tol;
  const b = bounds(e, w, h);
  if (!b) return false;
  const inside = x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol;
  if (!inside) return false;
  if (e.tool === 'text' || e.fill) return true;
  const core = x > b[0] + tol && x < b[2] - tol && y > b[1] + tol && y < b[3] - tol;
  return !core;
}
function shifted(e: El, dx: number, dy: number): El {
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  const move = (p?: [number, number]): [number, number] | undefined => (p ? [r4(p[0] + dx), r4(p[1] + dy)] : undefined);
  return { ...e, pts: e.pts?.map((n, i) => r4(n + (i % 2 === 0 ? dx : dy))), a: move(e.a), b: move(e.b) };
}

// A shared board for teaching. Tools: pen, highlighter, eraser, shapes (with fill), text, laser pointer and move.
// Also: several pages and four page backgrounds. Only the teacher turns pages and changes the background.
export const Board: React.FC<{ room: VideoRoom }> = ({ room }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const els = useRef<El[]>([]);
  const lasers = useRef<Map<string, { x: number; y: number; at: number }>>(new Map());
  const live = useRef<{ el: El; sent: number; timer: number } | null>(null);
  const drag = useRef<{ a: [number, number]; b: [number, number] } | null>(null);
  const moving = useRef<{ id: string; from: [number, number]; orig: El; now: El } | null>(null);
  const lastLaser = useRef(0);
  const frame = useRef(0);
  const pageRef = useRef(0);
  const bgs = useRef<Record<number, Bg>>({});
  const [tool, setTool] = useState<Tool>('pen');
  const [shape, setShape] = useState<Shape>('line');
  const [fill, setFill] = useState(false);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [page, setPageState] = useState(0);
  const [total, setTotal] = useState(1);
  const [typing, setTyping] = useState<{ x: number; y: number } | null>(null);
  const [word, setWord] = useState('');
  const [, bump] = useState(0);
  const me = room.self;
  const may = room.mayDraw(me);
  const boss = privileged(me.role);

  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvas.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      if (!layer.current) layer.current = document.createElement('canvas');
      const l = layer.current;
      if (l.width !== c.width || l.height !== c.height) { l.width = c.width; l.height = c.height; }
      const lctx = l.getContext('2d');
      if (!lctx) return;
      const pg = pageRef.current;
      const list = els.current.filter((e) => e.pg === pg).map((e) => (moving.current?.id === e.id ? moving.current.now : e));
      if (drag.current) {
        const t: Kind = tool === 'shape' ? shape : 'line';
        list.push({ id: 'p', by: me.id, pg, tool: t, color, size, fill, a: drag.current.a, b: drag.current.b });
      }
      paintInk(lctx, c.width, c.height, list);
      paintBackground(ctx, c.width, c.height, bgs.current[pg] ?? 'white');
      ctx.drawImage(l, 0, 0);
      if (moving.current) {
        const b = bounds(moving.current.now, c.width, c.height);
        if (b) { ctx.save(); ctx.setLineDash([6, 4]); ctx.strokeStyle = '#0055ff'; ctx.lineWidth = 1.5; ctx.strokeRect(b[0] - 6, b[1] - 6, b[2] - b[0] + 12, b[3] - b[1] + 12); ctx.restore(); }
      }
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
  }, [color, fill, me.id, shape, size, tool]);

  const drawRef = useRef(draw);
  drawRef.current = draw;
  const redraw = useCallback(() => drawRef.current(), []);
  const totalRef = useRef(1);
  totalRef.current = total;

  const goPage = useCallback((n: number, count?: number) => {
    pageRef.current = n;
    setPageState(n);
    if (count) setTotal((t) => Math.max(t, count, n + 1));
    else setTotal((t) => Math.max(t, n + 1));
    moving.current = null;
    redraw();
  }, [redraw]);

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
    const upsert = (el: El, from: Person): void => {
      const i = els.current.findIndex((x) => x.id === el.id);
      if (i >= 0) {
        // Only the owner, or the teacher, may change something that is already on the board.
        if (els.current[i].by !== from.id && !privileged(from.role)) return;
        els.current[i] = el;
      } else els.current.push(el);
    };
    const off = room.onBoard((from: Person, m: BoardMessage) => {
      const allowed = room.mayDraw(from);
      if (m.k === 'need') {
        if (privileged(room.self.role)) {
          room.sendBoard({ k: 'page', n: pageRef.current, total: totalRef.current }, from.id);
          Object.entries(bgs.current).forEach(([pg, bg]) => room.sendBoard({ k: 'bg', pg: Number(pg), bg }, from.id));
          els.current.forEach((el) => room.sendBoard({ k: 'el', el }, from.id));
        }
        return;
      }
      if (m.k === 'page') {
        if (privileged(from.role)) goPage(Math.max(0, Math.min(MAX_PAGES - 1, Math.floor(Number(m.n) || 0))), Math.min(MAX_PAGES, Math.floor(Number(m.total) || 1)));
        return;
      }
      if (m.k === 'bg') {
        if (privileged(from.role)) { bgs.current[Math.max(0, Math.min(MAX_PAGES - 1, Math.floor(Number(m.pg) || 0)))] = cleanBg(m.bg); redraw(); }
        return;
      }
      if (m.k === 'clear') {
        if (privileged(from.role)) { const pg = m.pg === undefined ? null : Number(m.pg); els.current = pg === null ? [] : els.current.filter((e) => e.pg !== pg); redraw(); }
        return;
      }
      if (!allowed) return;
      if (m.k === 'laser') { lasers.current.set(from.id, { x: Number(m.x) || 0, y: Number(m.y) || 0, at: Date.now() }); redraw(); return; }
      if (m.k === 'pts' && typeof m.id === 'string' && Array.isArray(m.p)) {
        const found = els.current.find((x) => x.id === m.id);
        const add = (m.p as unknown[]).map(Number).filter((n) => Number.isFinite(n));
        if (found && found.by === from.id) found.pts = [...(found.pts ?? []), ...add].slice(-20000);
        else if (!found) {
          const kind: Kind = m.tool === 'eraser' ? 'eraser' : m.tool === 'highlight' ? 'highlight' : 'pen';
          els.current.push({ id: String(m.id).slice(0, 40), by: from.id, pg: Math.max(0, Math.min(MAX_PAGES - 1, Math.floor(Number(m.pg) || 0))), tool: kind, color: String(m.color ?? '#111827').slice(0, 9), size: Number(m.size) || 4, pts: add });
        }
        redraw(); return;
      }
      if (m.k === 'el' && m.el && typeof m.el === 'object') {
        const el = m.el as El;
        if (typeof el.id !== 'string' || el.id.length > 40) return;
        const byOwner = privileged(from.role) ? el.by : from.id;
        const pg = Math.max(0, Math.min(MAX_PAGES - 1, Math.floor(Number(el.pg) || 0)));
        upsert({ ...el, pg, fill: Boolean(el.fill), by: typeof byOwner === 'string' ? byOwner : from.id, text: el.text ? String(el.text).slice(0, 200) : undefined }, from);
        setTotal((t) => Math.max(t, pg + 1));
        redraw(); return;
      }
      if (m.k === 'undo' && typeof m.id === 'string') {
        els.current = els.current.filter((x) => !(x.id === m.id && (x.by === from.id || privileged(from.role))));
        redraw();
      }
    });
    const off2 = room.onChange(() => { bump((n) => n + 1); });
    room.sendBoard({ k: 'need' }); // a board that just opened asks the teacher for what is already drawn
    return () => { off(); off2(); };
  }, [room, redraw, goPage]);

  const point = (e: React.PointerEvent): [number, number] => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const r4 = (n: number) => Math.round(n * 10000) / 10000;

  const flush = (force: boolean) => {
    const l = live.current;
    if (!l || !l.el.pts) return;
    if (l.el.pts.length > l.sent) {
      room.sendBoard({ k: 'pts', id: l.el.id, pg: l.el.pg, tool: l.el.tool, color: l.el.color, size: l.el.size, p: l.el.pts.slice(l.sent) });
      l.sent = l.el.pts.length;
    }
    if (force) window.clearInterval(l.timer);
  };

  const down = (e: React.PointerEvent) => {
    if (!may) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    const pg = pageRef.current;
    if (tool === 'pen' || tool === 'eraser' || tool === 'highlight') {
      const el: El = { id: rid(), by: me.id, pg, tool, color, size, pts: [r4(x), r4(y)] };
      els.current.push(el);
      const timer = window.setInterval(() => flush(false), 50);
      live.current = { el, sent: 0, timer };
      draw();
    } else if (tool === 'shape') { drag.current = { a: [x, y], b: [x, y] }; draw(); }
    else if (tool === 'text') { setTyping({ x, y }); setWord(''); }
    else if (tool === 'laser') { room.sendBoard({ k: 'laser', x: r4(x), y: r4(y) }); lasers.current.set(me.id, { x, y, at: Date.now() }); draw(); }
    else if (tool === 'move') {
      const c = canvas.current;
      if (!c) return;
      const list = els.current.filter((el) => el.pg === pg && (boss || el.by === me.id));
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (hit(list[i], x * c.width, y * c.height, c.width, c.height)) { moving.current = { id: list[i].id, from: [x, y], orig: list[i], now: list[i] }; draw(); break; }
      }
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!may) return;
    const [x, y] = point(e);
    if (live.current?.el.pts) { live.current.el.pts.push(r4(x), r4(y)); draw(); }
    else if (drag.current) { drag.current.b = [x, y]; draw(); }
    else if (moving.current) { moving.current.now = shifted(moving.current.orig, x - moving.current.from[0], y - moving.current.from[1]); draw(); }
    else if (tool === 'laser' && e.buttons > 0 && Date.now() - lastLaser.current > 40) {
      lastLaser.current = Date.now();
      room.sendBoard({ k: 'laser', x: r4(x), y: r4(y) });
      lasers.current.set(me.id, { x, y, at: Date.now() }); draw();
    }
  };
  const up = () => {
    if (live.current) { flush(true); room.sendBoard({ k: 'pts', id: live.current.el.id, pg: live.current.el.pg, tool: live.current.el.tool, color: live.current.el.color, size: live.current.el.size, p: [] }); live.current = null; }
    if (drag.current) {
      const d = drag.current; drag.current = null;
      if (Math.abs(d.a[0] - d.b[0]) + Math.abs(d.a[1] - d.b[1]) > 0.01) {
        const el: El = { id: rid(), by: me.id, pg: pageRef.current, tool: shape, color, size, fill: fill && shape !== 'line' && shape !== 'arrow', a: [r4(d.a[0]), r4(d.a[1])], b: [r4(d.b[0]), r4(d.b[1])] };
        els.current.push(el); room.sendBoard({ k: 'el', el });
      }
      draw();
    }
    if (moving.current) {
      const m = moving.current; moving.current = null;
      if (m.now !== m.orig) {
        const i = els.current.findIndex((x) => x.id === m.id);
        if (i >= 0) { els.current[i] = m.now; room.sendBoard({ k: 'el', el: m.now }); }
      }
      draw();
    }
  };

  const place = () => {
    if (!typing) return;
    const text = word.trim().slice(0, 200);
    if (text) {
      const el: El = { id: rid(), by: me.id, pg: pageRef.current, tool: 'text', color, size, a: [r4(typing.x), r4(typing.y)], text };
      els.current.push(el); room.sendBoard({ k: 'el', el });
    }
    setTyping(null); setWord(''); draw();
  };
  const undo = () => {
    for (let i = els.current.length - 1; i >= 0; i -= 1) {
      if (els.current[i].by === me.id && els.current[i].pg === pageRef.current) { const id = els.current[i].id; els.current.splice(i, 1); room.sendBoard({ k: 'undo', id }); break; }
    }
    draw();
  };
  const clear = () => {
    void confirmDialog({ title: 'Clear this page?', message: 'This clears the page for everyone in the class.', confirmLabel: 'Clear page', tone: 'danger' }).then((ok) => {
      if (!ok) return;
      const pg = pageRef.current;
      els.current = els.current.filter((e) => e.pg !== pg);
      room.sendBoard({ k: 'clear', pg });
      draw();
    });
  };
  const save = () => { const c = canvas.current; if (!c) return; const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `authaly-board-page-${pageRef.current + 1}.png`; a.click(); };

  const turn = (n: number) => {
    if (!boss || n < 0 || n >= MAX_PAGES) return;
    const count = Math.max(total, n + 1);
    goPage(n, count);
    room.sendBoard({ k: 'page', n, total: count });
  };
  const setBg = (bg: Bg) => {
    if (!boss) return;
    bgs.current[pageRef.current] = bg;
    if (bg === 'dark' && color === COLORS[0]) setColor(COLORS[1]);
    if (bg !== 'dark' && color === COLORS[1]) setColor(COLORS[0]);
    room.sendBoard({ k: 'bg', pg: pageRef.current, bg });
    draw();
  };
  const bg = bgs.current[page] ?? 'white';

  const tb = (on: boolean) => `flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl px-2 text-[10px] font-bold ${on ? 'bg-[#0055FF] text-white' : 'bg-slate-100 text-slate-700'} disabled:opacity-40`;
  const toolBtn = (t: Tool, label: string, aria: string, Icon: typeof Pencil) => (
    <button type="button" aria-label={aria} aria-pressed={tool === t} disabled={!may} onClick={() => setTool(t)} className={tb(tool === t)}><Icon className="h-4 w-4" />{label}</button>
  );
  return (
    <section aria-label="Board" className="space-y-2 rounded-2xl bg-white p-2 text-[#0A0D14]">
      <div ref={box} className="relative w-full overflow-hidden rounded-xl border border-slate-200">
        <canvas ref={canvas} data-testid="board" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="block w-full" style={{ touchAction: 'none', cursor: may ? (tool === 'text' ? 'text' : tool === 'move' ? 'move' : 'crosshair') : 'not-allowed' }} />
        {typing && (
          <input autoFocus aria-label="Board text" value={word} maxLength={200} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') place(); if (e.key === 'Escape') setTyping(null); }} onBlur={place}
            className="absolute rounded border border-[#0055FF] bg-white px-1 text-sm text-black" style={{ left: `${typing.x * 100}%`, top: `${typing.y * 100}%`, maxWidth: '60%' }} />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs font-bold" aria-label="Pages">
        {boss ? (
          <span className="flex items-center gap-1.5">
            <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => turn(page - 1)} className={tb(false)}><ChevronLeft className="h-4 w-4" /></button>
            <span role="status" aria-label="Page number">Page {page + 1} of {total}</span>
            <button type="button" aria-label="Next page" disabled={page + 1 >= total} onClick={() => turn(page + 1)} className={tb(false)}><ChevronRight className="h-4 w-4" /></button>
            <button type="button" aria-label="Add page" disabled={total >= MAX_PAGES} onClick={() => turn(total)} className={tb(false)}><Plus className="h-4 w-4" />Page</button>
          </span>
        ) : <span role="status" aria-label="Page number">Page {page + 1} of {total}</span>}
        {boss && (
          <span className="flex items-center gap-1.5" role="group" aria-label="Page background">
            {([['white', Square, 'Blank'], ['lines', AlignJustify, 'Lines'], ['grid', LayoutGrid, 'Graph'], ['dark', Moon, 'Dark']] as const).map(([k, Icon, label]) => (
              <button key={k} type="button" aria-label={`Background ${label}`} aria-pressed={bg === k} onClick={() => setBg(k)} className={tb(bg === k)}><Icon className="h-4 w-4" />{label}</button>
            ))}
          </span>
        )}
      </div>
      {!may && <p role="status" className="rounded-lg bg-slate-100 p-2 text-center text-xs font-semibold">Only your teacher can draw right now. You can watch.</p>}
      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Board tools">
        {toolBtn('pen', 'Pen', 'Pen', Pencil)}
        {toolBtn('highlight', 'Marker', 'Highlighter', Highlighter)}
        {toolBtn('eraser', 'Eraser', 'Eraser', Eraser)}
        {toolBtn('shape', 'Shapes', 'Shapes', Shapes)}
        {toolBtn('text', 'Text', 'Text', Type)}
        {toolBtn('laser', 'Laser', 'Laser pointer', Crosshair)}
        {toolBtn('move', 'Move', 'Move', Move)}
      </div>
      {tool === 'shape' && may && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Shape">
          {([['line', Minus, 'Line'], ['arrow', ArrowUpRight, 'Arrow'], ['rect', Square, 'Box'], ['ellipse', Circle, 'Circle'], ['triangle', Triangle, 'Triangle']] as const).map(([k, Icon, label]) => (
            <button key={k} type="button" aria-label={`Shape ${label}`} aria-pressed={shape === k} onClick={() => setShape(k)} className={tb(shape === k)}><Icon className="h-4 w-4" />{label}</button>
          ))}
          <button type="button" aria-label="Fill shape" aria-pressed={fill} onClick={() => setFill(!fill)} className={tb(fill)}><PaintBucket className="h-4 w-4" />Fill</button>
        </div>
      )}
      {tool === 'move' && may && <p className="text-[11px] font-semibold text-slate-500">Touch a drawing and drag it. {boss ? 'You can move anything.' : 'You can move your own drawings.'}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {COLORS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} disabled={!may} onClick={() => setColor(c)} className={`h-8 w-8 rounded-full border-2 ${color === c ? 'border-[#0055FF]' : 'border-slate-200 shadow'}`} style={{ background: c }} />)}
        <span className="mx-1 h-6 w-px bg-slate-300" />
        {SIZES.map((s) => <button key={s} type="button" aria-label={`Thickness ${s}`} aria-pressed={size === s} disabled={!may} onClick={() => setSize(s)} className={`flex h-9 w-9 items-center justify-center rounded-lg ${size === s ? 'bg-[#0055FF]/15' : 'bg-slate-100'}`}><span className="rounded-full bg-black" style={{ width: s + 4, height: s + 4 }} /></button>)}
        <span className="ml-auto flex gap-1.5">
          <button type="button" aria-label="Undo" disabled={!may} onClick={undo} className={tb(false)}><Undo2 className="h-4 w-4" />Undo</button>
          {boss && <button type="button" aria-label="Clear board" onClick={clear} className={tb(false)}><Trash2 className="h-4 w-4" />Clear</button>}
          <button type="button" aria-label="Save board picture" onClick={save} className={tb(false)}><Download className="h-4 w-4" />Save</button>
        </span>
      </div>
      {boss && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={room.studentsMayDraw} onChange={(e) => room.setStudentsMayDraw(e.target.checked)} /> Let students draw too
        </label>
      )}
    </section>
  );
};
export default Board;
